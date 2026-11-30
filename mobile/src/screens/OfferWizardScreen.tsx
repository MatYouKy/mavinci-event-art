import React from 'react';
import { StyleSheet, View } from 'react-native';
import { StackActions, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';

import { OfferWizardFlow } from '../components/Offers/OfferWizardFlow';
import { useNotice } from '../components/Inquiries/InquiryKit';
import { colors } from '../theme';

/*
 * „Nowa oferta” dla eventu w telefonie i na tablecie (dział Oferty → wybór eventu, karta eventu → Oferty): kreator oferty 1:1
 * z CRM i Makiem (`OfferWizardFlow`). Po utworzeniu — strona oferty (`Offer`) w miejscu kreatora, jak na Macu: PDF od razu,
 * założenia eventu z „Zaproponuj z AI”, akceptacja rabatu i wysyłka.
 */

export type OfferWizardRouteParams = { eventId: string; eventName?: string };

export default function OfferWizardScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<RouteProp<{ OfferWizard: OfferWizardRouteParams }, 'OfferWizard'>>();
  const { eventId } = route.params;
  const notice = useNotice();

  const close = () => (navigation.canGoBack() ? navigation.goBack() : undefined);

  return (
    <View style={styles.screen}>
      <OfferWizardFlow key={eventId} eventId={eventId} notice={notice} onCancel={close}
        onCreated={(created) => navigation.dispatch(StackActions.replace('Offer', {
          offerId: created.id, created: true, message: created.message, notReady: created.notReady,
        }))} />
      {notice.overlay}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background.primary },
});
