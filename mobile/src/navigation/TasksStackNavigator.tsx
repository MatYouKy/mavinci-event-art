import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import TasksScreen from '../screens/TasksScreen';
import TaskDetailScreen from '../screens/TaskDetailScreen';
import PermissionGate from '../components/PermissionGate';

export type TasksStackParamList = {
  /** `create` — kolejne wywołanie „Nowe zadanie” z szybkich akcji otwiera formularz ponownie. */
  TasksList: { create?: number } | undefined;
  TaskDetail: { taskId: string };
};

const Stack = createNativeStackNavigator<TasksStackParamList>();

export default function TasksStackNavigator() {
  return (
    <PermissionGate module="tasks">
      <Stack.Navigator>
        <Stack.Screen
          name="TasksList"
          component={TasksScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="TaskDetail"
          component={TaskDetailScreen}
          options={{ headerShown: false }}
        />
      </Stack.Navigator>
    </PermissionGate>
  );
}
