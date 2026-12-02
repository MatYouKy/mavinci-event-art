import { useRoute, useNavigation } from '@react-navigation/native';
import React, { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { colors } from '../theme';
import EquipmentScreen, { EquipmentListItem } from '../screens/EquipmentScreen';
import EquipmentDetailScreen from '../screens/EquipmentDetailScreen';
import PermissionGate from '../components/PermissionGate';

/*
 * Magazyn: lista sprzętu i karta pozycji. Lista zostaje zamontowana pod kartą (ukryta), więc po powrocie filtry, wyszukiwanie
 * i przewinięcie są jak przed otwarciem karty; lista odświeża się wtedy po cichu (`refreshKey`).
 */
export default function EquipmentStackNavigator() {
  const [selectedItem, setSelectedItem] = useState<{ id: string; isKit: boolean } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  useEffect(() => {
    if (route.params?.equipmentId) {
      setSelectedItem({ id: route.params.equipmentId, isKit: false });
      navigation.setParams({ equipmentId: undefined });
    }
  }, [route.params?.equipmentId, navigation]);
  return (
    <PermissionGate module="equipment">
      {selectedItem ? (
        <View style={styles.container}>
          <EquipmentDetailScreen
            key={`${selectedItem.isKit ? 'kit' : 'eq'}-${selectedItem.id}`}
            equipmentId={selectedItem.id}
            isKit={selectedItem.isKit}
            onBack={() => {
              setSelectedItem(null);
              setRefreshKey((current) => current + 1);
            }}
          />
        </View>
      ) : null}
      <View style={[styles.container, selectedItem ? styles.hidden : null]}>
        <EquipmentScreen
          refreshKey={refreshKey}
          onItemPress={(item: EquipmentListItem) =>
            setSelectedItem({ id: item.id, isKit: !!item.is_kit })
          }
        />
      </View>
    </PermissionGate>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  hidden: {
    display: 'none',
  },
});
