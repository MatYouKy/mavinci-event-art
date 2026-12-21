import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { sendSellerAccessEmail } from '@/lib/seller/accessEmail.server';
import { passwordAccessUrl } from '@/lib/passwordAccess';
import {
  createPasswordAccessLink, discardPasswordAccessLink, finalizePasswordAccessLink, revokePasswordAccessLinks,
} from '@/lib/passwordAccessLinks.server';

export const runtime = 'nodejs';

const hasPermission = (employee: any) => {
  const permissions = Array.isArray(employee?.permissions) ? employee.permissions : [];
  return employee?.role === 'admin'
    || employee?.access_level === 'admin'
    || permissions.includes('admin')
    || permissions.includes('contacts_manage')
    || permissions.includes('finances_manage');
};

export async function POST(request: NextRequest) {
  try {
    const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return NextResponse.json({ error: 'Brak autoryzacji' }, { status: 401 });

    const admin = createSupabaseAdminClient();
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return NextResponse.json({ error: 'Sesja wygasła' }, { status: 401 });

    const { data: employee } = await admin
      .from('employees')
      .select('id,role,access_level,permissions,name,surname,email,phone_number')
      .or(`id.eq.${authData.user.id},auth_user_id.eq.${authData.user.id}`)
      .eq('is_active', true)
      .maybeSingle();
    if (!hasPermission(employee)) return NextResponse.json({ error: 'Brak uprawnień do zapraszania sprzedawców' }, { status: 403 });

    const { salesPartnerId, forceEmail = false, message, delivery, action } = await request.json();
    // `delivery: 'link'` — bez e-maila: link do pierwszego logowania (albo ustawienia nowego hasła) wraca do CRM, a pracownik
    // wysyła go sprzedawcy własną wiadomością (SMS, WhatsApp, własny e-mail). Ten sam link co w zaproszeniu e-mailem.
    const linkOnly = delivery === 'link';
    if (!salesPartnerId) return NextResponse.json({ error: 'Nie wskazano sprzedawcy' }, { status: 400 });
    // Osobista wiadomość zapraszającego (CRM, aplikacja na Maca) — opcjonalna, dołączana do e-maila jako tekst.
    const personalMessage = typeof message === 'string' ? message.trim().slice(0, 2000) : '';

    // Respect caller RLS before using service-role access to create/link accounts.
    const user = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: profile, error: profileError } = await user
      .from('sales_partner_profiles')
      .select('id,partner_type,status,organization_id,portal_default_company_id,portal_enabled,portal_auth_user_id,manager_id,contact:contacts!contact_id(email,full_name)')
      .eq('id', salesPartnerId)
      .maybeSingle();
    if (profileError || !profile) {
      return NextResponse.json({ error: 'Brak dostępu do wskazanego sprzedawcy' }, { status: 403 });
    }
    const contact = Array.isArray((profile as any)?.contact) ? (profile as any).contact[0] : (profile as any)?.contact;

    // „Unieważnij linki” (u522): wszystkie ważne linki do ustawienia hasła przestają działać — także przy wyłączonym portalu.
    if (action === 'revoke') {
      if (!profile.portal_auth_user_id) {
        return NextResponse.json({ error: 'Sprzedawca nie ma jeszcze konta portalu — nie ma linków do unieważnienia.' }, { status: 400 });
      }
      const revoked = await revokePasswordAccessLinks(admin, { authUserId: profile.portal_auth_user_id, actorId: employee?.id || null });
      return NextResponse.json({ success: true, revoked }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (!profile.portal_enabled || profile.status !== 'active' || !contact) {
      return NextResponse.json({ error: 'Profil nie jest aktywnym sprzedawcą zewnętrznym z włączonym portalem' }, { status: 400 });
    }
    if (!contact?.email) return NextResponse.json({ error: 'Kontakt nie ma adresu e-mail' }, { status: 400 });

    // Validate the CRM assignment before creating an auth account or sending mail.
    if (!profile.organization_id) return NextResponse.json({ error: 'Przypisz organizację do sprzedawcy przed wysłaniem zaproszenia.' }, { status: 400 });
    const { data: organization, error: organizationError } = await admin.from('organizations').select('id,business_type,location_id').eq('id', profile.organization_id).maybeSingle();
    if (organizationError || !organization) return NextResponse.json({ error: 'Nie udało się odczytać organizacji sprzedawcy. Niczego nie wysłano.' }, { status: 400 });
    if ((profile.partner_type === 'hotel_employee' || organization.business_type === 'hotel') && !organization.location_id) {
      return NextResponse.json({ error: 'Powiąż hotel z lokalizacją w CRM przed wysłaniem zaproszenia.' }, { status: 400 });
    }
    const { data: terms, error: termsError } = await admin.from('sales_partner_brand_terms').select('my_company_id,company:my_companies!my_company_id(is_active,name)').eq('sales_partner_id', profile.id).eq('is_active', true);
    const activeTerms = (terms || []).filter(term => {
      const company = Array.isArray(term.company) ? term.company[0] : term.company;
      return company?.is_active === true;
    });
    if (termsError || !activeTerms.length || (activeTerms.length > 1 && !activeTerms.some(term => term.my_company_id === profile.portal_default_company_id))) {
      return NextResponse.json({ error: 'Wskaż aktywny domyślny cennik nowych ofert w profilu sprzedawcy. Niczego nie wysłano.' }, { status: 400 });
    }

    let linkedUser: any = null;
    const alreadyLinked = Boolean(profile.portal_auth_user_id);
    let foundExistingUser = false;
    if (profile.portal_auth_user_id) {
      const { data, error } = await admin.auth.admin.getUserById(profile.portal_auth_user_id);
      if (error || !data.user) {
        return NextResponse.json({ error: 'Powiązane konto logowania już nie istnieje' }, { status: 409 });
      }
      linkedUser = data.user;
      // Adres e-mail kontaktu zmieniono po zaproszeniu (np. literówka): konto portalu dalej ma stary adres, a ponowne
      // zaproszenie szłoby tam. Konto, na które nikt się jeszcze nie zalogował, przenosimy na aktualny adres kontaktu;
      // konto już używane zmienia się świadomie (sprzedawca loguje się tym adresem) — tylko komunikat.
      const accountEmail = String(linkedUser.email || '').toLocaleLowerCase();
      const contactEmail = String(contact.email).trim().toLocaleLowerCase();
      if (accountEmail && accountEmail !== contactEmail) {
        if (linkedUser.last_sign_in_at) {
          return NextResponse.json({
            error: `Konto portalu loguje się adresem ${linkedUser.email}, a kontakt ma teraz ${contact.email}. Sprzedawca już korzystał z konta — zmień adres logowania w porozumieniu z nim albo przywróć poprzedni adres w kontakcie. Niczego nie wysłano.`,
          }, { status: 409 });
        }
        let owner: any = null;
        for (let page = 1; page <= 10 && !owner; page += 1) {
          const { data: listed } = await admin.auth.admin.listUsers({ page, perPage: 100 });
          owner = listed?.users?.find((user) => user.id !== linkedUser.id && user.email?.toLocaleLowerCase() === contactEmail);
          if (!listed?.users || listed.users.length < 100) break;
        }
        if (owner) {
          return NextResponse.json({ error: `Adres ${contact.email} ma już inne konto logowania. Użyj innego adresu albo napisz do administratora. Niczego nie wysłano.` }, { status: 409 });
        }
        const { data: moved, error: moveError } = await admin.auth.admin.updateUserById(linkedUser.id, { email: contactEmail, email_confirm: true });
        if (moveError || !moved?.user) {
          return NextResponse.json({ error: moveError?.message || 'Nie udało się zmienić adresu konta portalu. Niczego nie wysłano.' }, { status: 400 });
        }
        linkedUser = moved.user;
      }
    } else {
      for (let page = 1; page <= 10 && !linkedUser; page += 1) {
        const { data } = await admin.auth.admin.listUsers({ page, perPage: 100 });
        linkedUser = data?.users?.find((user) => user.email?.toLocaleLowerCase() === contact.email.toLocaleLowerCase());
        if (!data?.users || data.users.length < 100) break;
      }
      foundExistingUser = Boolean(linkedUser);
    }

    let invited = false;
    let linkType: 'invite' | 'recovery' | null = null;
    if (!linkedUser) {
      // generateLink tworzy konto (niepotwierdzone). Jego token Supabase nie trafia do e-maila — wygasa po godzinie.
      // Sprzedawca dostaje własny link (14 dni, `password_access_links`), niżej.
      const { data, error } = await admin.auth.admin.generateLink({
        type: 'invite',
        email: contact.email,
        options: {
          redirectTo: passwordAccessUrl('seller'),
          data: { portal: 'seller', sales_partner_id: profile.id, full_name: contact.full_name },
        },
      });
      if (error || !data.user || !data.properties?.hashed_token) {
        return NextResponse.json({ error: error?.message || 'Nie udało się przygotować zaproszenia' }, { status: 400 });
      }
      linkedUser = data.user;
      linkType = 'invite';
      invited = true;
    }

    const { data: crmEmployee } = await admin
      .from('employees')
      .select('id')
      .eq('auth_user_id', linkedUser.id)
      .maybeSingle();
    if (crmEmployee) {
      return NextResponse.json({
        error: 'Ten adres e-mail należy już do pracownika CRM. Użyj innego adresu dla konta sprzedawcy.',
      }, { status: 409 });
    }

    const { data: otherProfile } = await admin
      .from('sales_partner_profiles')
      .select('id')
      .eq('portal_auth_user_id', linkedUser.id)
      .neq('id', profile.id)
      .maybeSingle();
    if (otherProfile) {
      return NextResponse.json({
        error: 'Ten adres e-mail jest już powiązany z innym sprzedawcą.',
      }, { status: 409 });
    }

    const { error: metadataError } = await admin.auth.admin.updateUserById(linkedUser.id, {
      user_metadata: {
        ...(linkedUser.user_metadata || {}),
        portal: 'seller',
        sales_partner_id: profile.id,
        full_name: contact.full_name,
      },
    });
    if (metadataError) {
      return NextResponse.json({ error: metadataError.message }, { status: 400 });
    }

    if (!alreadyLinked) {
      const { error: linkError } = await admin
        .from('sales_partner_profiles')
        .update({ portal_auth_user_id: linkedUser.id })
        .eq('id', profile.id)
        .is('portal_auth_user_id', null);
      if (linkError) return NextResponse.json({ error: linkError.message }, { status: 400 });
    }

    const shouldSendEmail = invited || foundExistingUser || forceEmail || linkOnly;
    if (!invited && shouldSendEmail) {
      // Konto, które nie ustawiło jeszcze hasła (nie przyjęło zaproszenia), dalej dostaje „Utwórz hasło”.
      linkType = linkedUser.email_confirmed_at || linkedUser.last_sign_in_at ? 'recovery' : 'invite';
    }

    // Własny link (14 dni): token Supabase powstaje dopiero, gdy sprzedawca zapisze hasło — `/bridge/auth/access-link`.
    // Nowy link zastępuje wcześniejsze dopiero po wysłaniu (`finalizePasswordAccessLink`); link, którego nie udało się wysłać,
    // jest usuwany — wcześniejszy działa dalej. Dziennik dostępu: „Nowy link” z osobą i sposobem wysyłki.
    let actionUrl: string | null = null;
    let accessLink: { id: string; expiresAt: Date } | null = null;
    if (shouldSendEmail && linkType) {
      try {
        const link = await createPasswordAccessLink(admin, {
          authUserId: linkedUser.id,
          email: linkedUser.email || contact.email,
          portal: 'seller',
          type: linkType,
          createdBy: employee?.id || null,
          salesPartnerId: profile.id,
          delivery: linkOnly ? 'link' : 'email',
        });
        actionUrl = link.url;
        accessLink = link;
      } catch (linkError: any) {
        return NextResponse.json({ error: linkError?.message || 'Nie udało się przygotować linku do ustawienia hasła' }, { status: 400 });
      }
    }

    if (linkOnly) {
      if (!actionUrl || !linkType || !accessLink) return NextResponse.json({ error: 'Nie udało się przygotować linku. Spróbuj ponownie.' }, { status: 400 });
      await finalizePasswordAccessLink(admin, accessLink, { authUserId: linkedUser.id, type: linkType, delivery: 'link', actorId: employee?.id || null });
      return NextResponse.json({
        success: true, invited, alreadyLinked, emailSent: false, linkOnly: true,
        actionUrl,
        newAccount: linkType === 'invite',
        email: linkedUser.email || contact.email,
      }, { headers: { 'Cache-Control': 'no-store' } });
    }

    let emailSent = false;
    if (shouldSendEmail && actionUrl && linkType) {
      const accountEmail = linkedUser.email || contact.email;
      const invitedBy = [employee?.name, employee?.surname].filter(Boolean).join(' ') || null;
      // Instrukcja „Jak zacząć”: marki z aktywnych warunków, opiekun sprzedawcy (bez opiekuna — zapraszający pracownik).
      const brands = activeTerms.map((term) => {
        const company = Array.isArray(term.company) ? term.company[0] : term.company;
        return String(company?.name || '').trim();
      }).filter(Boolean);
      const { data: manager } = profile.manager_id
        ? await admin.from('employees').select('name,surname,email,phone_number').eq('id', profile.manager_id).maybeSingle()
        : { data: null };
      const guidePerson = manager || employee;
      const guideName = [guidePerson?.name, guidePerson?.surname].filter(Boolean).join(' ');
      try {
        await sendSellerAccessEmail({
          to: accountEmail,
          recipientName: contact.full_name,
          actionUrl,
          isNewAccount: linkType === 'invite',
          invitedBy,
          guide: {
            brands,
            contact: guideName ? {
              label: manager ? 'Twój opiekun w MAVINCI' : 'Kontakt w MAVINCI',
              name: guideName,
              email: guidePerson?.email || null,
              phone: guidePerson?.phone_number || null,
            } : null,
            message: personalMessage || null,
            messageFrom: invitedBy,
          },
        });
      } catch (sendError) {
        if (accessLink) await discardPasswordAccessLink(admin, accessLink.id);
        throw sendError;
      }
      if (accessLink) {
        await finalizePasswordAccessLink(admin, accessLink, { authUserId: linkedUser.id, type: linkType, delivery: 'email', actorId: employee?.id || null });
      }
      emailSent = true;
    }

    return NextResponse.json({
      success: true,
      invited,
      alreadyLinked,
      emailSent,
      email: linkedUser.email || contact.email,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Nie udało się przygotować dostępu do portalu' }, { status: 500 });
  }
}
