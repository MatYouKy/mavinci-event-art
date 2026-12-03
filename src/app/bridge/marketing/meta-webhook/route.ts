import { createHmac, timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { publicationsForExternalIds, recordInstagramMention, syncSocialComments } from '@/lib/social/socialMeta.server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const mode = request.nextUrl.searchParams.get('hub.mode');
  const token = request.nextUrl.searchParams.get('hub.verify_token');
  const challenge = request.nextUrl.searchParams.get('hub.challenge');
  if (
    mode === 'subscribe' &&
    challenge &&
    process.env.META_WEBHOOK_VERIFY_TOKEN &&
    token === process.env.META_WEBHOOK_VERIFY_TOKEN
  ) {
    return new NextResponse(challenge, { status: 200 });
  }
  return NextResponse.json({ error: 'Nieprawidłowa weryfikacja webhooka.' }, { status: 403 });
}

function validSignature(rawBody: string, signature: string | null) {
  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret) return process.env.NODE_ENV !== 'production';
  if (!signature?.startsWith('sha256=')) return false;
  const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length && timingSafeEqual(actualBuffer, expectedBuffer);
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!validSignature(rawBody, request.headers.get('x-hub-signature-256'))) {
    return NextResponse.json({ error: 'Nieprawidłowy podpis webhooka.' }, { status: 401 });
  }

  try {
    const payload = JSON.parse(rawBody);
    const admin = createSupabaseAdminClient();
    // Komentarze opublikowanych postów social media: strona (pole `feed`, komentarz) i Instagram (pole `comments`).
    // Treść pobieramy z Graph API (te same reguły co odświeżanie), webhook wskazuje tylko, który post odświeżyć.
    const commentTargets = { facebook: [] as string[], instagram: [] as string[] };
    // @wzmianki naszego konta Instagram (pole `mentions` w subskrypcji webhooków aplikacji Meta) — do „Oznaczyli nas”.
    const mentionTargets: Array<{ account: string; media: string; comment: string | null }> = [];
    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        if (payload.object === 'instagram' && change.field === 'mentions' && change.value?.media_id && entry.id) {
          mentionTargets.push({
            account: String(entry.id), media: String(change.value.media_id), comment: change.value.comment_id ? String(change.value.comment_id) : null,
          });
        }
        if (payload.object === 'page' && change.field === 'feed' && change.value?.item === 'comment' && change.value?.post_id) {
          commentTargets.facebook.push(String(change.value.post_id));
        }
        if (payload.object === 'instagram' && change.field === 'comments' && change.value?.media?.id) {
          commentTargets.instagram.push(String(change.value.media.id));
        }
      }
    }
    if (commentTargets.facebook.length || commentTargets.instagram.length) {
      try {
        const publicationIds = await publicationsForExternalIds(admin, commentTargets);
        if (publicationIds.length) await syncSocialComments({ publicationIds: publicationIds.slice(0, 20) });
      } catch (commentError) {
        console.error('[meta marketing webhook] comments', commentError);
      }
    }
    for (const target of mentionTargets.slice(0, 20)) {
      try {
        await recordInstagramMention(target.account, target.media, target.comment);
      } catch (mentionError) {
        console.error('[meta marketing webhook] mentions', mentionError);
      }
    }
    if (payload.object !== 'page') return NextResponse.json({ received: true });
    let inserted = 0;

    for (const entry of payload.entry || []) {
      const pageId = String(entry.id || '');
      if (!pageId) continue;
      const { data: integration, error: integrationError } = await admin
        .from('marketing_integrations')
        .select('id, company_id')
        .eq('provider', 'meta')
        .contains('settings', { page_id: pageId })
        .maybeSingle();
      if (integrationError || !integration) continue;

      // Lead Ads notifications also remain visible for explicit qualification in the funnel.
      for (const change of entry.changes || []) {
        if (change.field !== 'leadgen' || !change.value?.leadgen_id) continue;
        const lead = change.value;
        const { error } = await admin.from('marketing_messages').upsert({
          company_id: integration.company_id, integration_id: integration.id, provider: 'meta',
          external_message_id: `leadgen:${lead.leadgen_id}`, message_preview: 'Nowe zgłoszenie z formularza Meta — uzupełnij dane kontaktowe z panelu reklamowego.',
          received_at: lead.created_time ? new Date(Number(lead.created_time) * 1000).toISOString() : new Date().toISOString(),
          metadata: { source: 'leadgen', leadgen_id: String(lead.leadgen_id), form_id: lead.form_id, page_id: pageId },
        }, { onConflict: 'integration_id,external_message_id', ignoreDuplicates: true });
        if (error) throw error;
        inserted += 1;
      }
      for (const event of entry.messaging || []) {
        const message = event.message;
        if (!message?.mid || message.is_echo) continue;
        const preview = String(
          message.text ||
            message.attachments?.[0]?.payload?.title ||
            (message.attachments?.length ? '[Załącznik]' : '[Wiadomość]'),
        ).slice(0, 500);
        const { error } = await admin.from('marketing_messages').upsert(
          {
            company_id: integration.company_id,
            integration_id: integration.id,
            provider: 'meta',
            external_thread_id: event.sender?.id || null,
            external_message_id: String(message.mid),
            sender_external_id: event.sender?.id || null,
            sender_name: null,
            message_preview: preview,
            received_at: event.timestamp
              ? new Date(Number(event.timestamp)).toISOString()
              : new Date().toISOString(),
            metadata: {
              source: 'webhook',
              attachments: message.attachments?.map((attachment: any) => attachment.type) || [],
            },
          },
          { onConflict: 'integration_id,external_message_id', ignoreDuplicates: true },
        );
        if (error) throw error;
        inserted += 1;
      }
    }

    return NextResponse.json({ received: true, inserted });
  } catch (error) {
    console.error('[meta marketing webhook]', error);
    return NextResponse.json({ error: 'Nie udało się przetworzyć webhooka.' }, { status: 500 });
  }
}
