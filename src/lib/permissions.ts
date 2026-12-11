/**
 * Permission Scope System
 *
 * Format: permissions są przechowywane jako TEXT[] array z scope
 * Każdy scope ma format: [module]_[action]
 *
 * Dostępne scope:
 * - equipment_view, equipment_manage, equipment_create
 * - employees_view, employees_manage, employees_create, employees_permissions
 * - clients_view, clients_manage, clients_create
 * - contacts_view, contacts_manage, contacts_create
 * - events_view, events_manage, events_create, event_categories_manage
 * - calendar_view, calendar_manage
 * - tasks_view, tasks_manage, tasks_create
 * - inquiries_view, inquiries_manage oraz zakresy own/pool/team/all/assign
 * - offers_view, offers_manage, offers_create
 * - contracts_view, contracts_manage, contracts_create
 * - attractions_view, attractions_manage, attractions_create
 * - messages_view, messages_manage, messages_assign
 * - marketing_campaigns_view, marketing_campaigns_manage, marketing_campaigns_approve
 * - chat_view, chat_manage, chat_create_group
 * - finances_view, finances_manage
 * - fleet_view, fleet_manage, fleet_create
 * - page_view, page_manage
 * - locations_view, locations_manage, locations_create
 * - time_tracking_view, time_tracking_manage
 * - databases_view, databases_manage
 * - invoices_view, invoices_manage - PRZESTARZAŁE: finanse nadaje employees.finance_company_access
 * - mavinci_live_view, mavinci_live_manage - panel i biblioteki Mavinci LIVE
 * - mavinci_live_light_magic, mavinci_live_quiz_show, mavinci_live_familiada,
 *   mavinci_live_wedding_show, mavinci_live_streaming - sekcje aplikacji desktopowej
 * - website_edit - edycja strony WWW (portfolio, usługi, zespół, itp.)
 * - presentations_view, presentations_manage - Strefa sprzedawcy → Prezentacje
 * - presentations_seller_test - Strefa sprzedawcy → tryb testera portalu (konto testowe; daje go też offers_create / offers_manage, u482)
 * - visualizations_view, visualizations_create, visualizations_manage - Wizualizacje: korzystanie, tworzenie, zarządzanie (u466, u467)
 */

import { IEmployee } from '@/app/(crm)/crm/employees/type';
import { ALL_PERMISSION_SCOPES } from '@/lib/permissionCatalog';
export type Employee = IEmployee;
type PermissionEmployee = Pick<IEmployee, 'access_level' | 'role' | 'permissions'> | null | undefined;

/**
 * Sprawdza czy użytkownik jest adminem
 */
export const isAdmin = (employee: PermissionEmployee): boolean => {
  if (!employee) return false;
  // Zgodnie z funkcjami bazy (invoice_finance_is_admin, can_manage_inquiry): rola, poziom dostępu lub uprawnienie „admin”.
  return (
    employee.access_level === 'admin' ||
    employee.role === 'admin' ||
    Boolean(employee.permissions?.includes('admin'))
  );
};

/**
 * Sprawdza czy użytkownik ma konkretny scope permission
 */
export const hasPermission = (employee: PermissionEmployee, scope: string): boolean => {
  if (!employee) return false;
  if (isAdmin(employee)) return true;
  return employee.permissions?.includes(scope) || false;
};

/**
 * Sprawdza czy użytkownik może przeglądać dany moduł
 * Zwraca true jeśli ma [module]_view lub [module]_manage
 */
export const canView = (employee: PermissionEmployee, module: string): boolean => {
  if (!employee) return false;
  if (isAdmin(employee)) return true;
  return hasPermission(employee, `${module}_view`) || hasPermission(employee, `${module}_manage`)
    || (['contracts', 'offers', 'events'].includes(module) && hasPermission(employee, `${module}_create`))
    || (['events', 'calendar'].includes(module) && hasPermission(employee, 'equipment_manage'))
    || module === 'time_tracking';
};

/**
 * Sprawdza czy użytkownik może zarządzać danym modułem
 * Zwraca true jeśli ma [module]_manage (edycja i usuwanie)
 */
export const canManage = (employee: PermissionEmployee, module: string): boolean => {
  if (!employee) return false;
  if (isAdmin(employee)) return true;
  return hasPermission(employee, `${module}_manage`);
};

/**
 * Sprawdza czy użytkownik może tworzyć nowe rekordy w danym module
 * Zwraca true jeśli ma [module]_create LUB [module]_manage
 */
export const canCreate = (employee: PermissionEmployee, module: string): boolean => {
  if (!employee) return false;
  if (isAdmin(employee)) return true;
  return hasPermission(employee, `${module}_create`) || hasPermission(employee, `${module}_manage`);
};

/**
 * Sprawdza czy użytkownik może zarządzać uprawnieniami pracowników
 */
export const canManagePermissions = (employee: PermissionEmployee): boolean => {
  if (!employee) return false;
  if (isAdmin(employee)) return true;
  return hasPermission(employee, 'employees_permissions');
};

/**
 * Zwraca listę wszystkich dostępnych scope dla danego modułu
 */
export const getModuleScopes = (module: string): string[] => {
  return module === 'time_tracking'
    ? ['time_tracking_view_own', 'time_tracking_view', 'time_tracking_manage']
    : [`${module}_view`, `${module}_manage`];
};

/**
 * Lista wszystkich modułów w systemie
 */
export const MODULES = [
  'equipment',
  'employees',
  'clients',
  'contacts',
  'events',
  'calendar',
  'tasks',
  'inquiries',
  'offers',
  'contracts',
  'attractions',
  'messages',
  'marketing_campaigns',
  'finances',
  'fleet',
  'page',
  'locations',
  'time_tracking',
  'databases',
  'invoices',
  'mavinci_live',
] as const;

export type ModuleName = (typeof MODULES)[number];

/**
 * Zwraca wszystkie możliwe scope permissions
 */
export const getAllScopes = (): string[] => {
  return [...ALL_PERMISSION_SCOPES];
};

/**
 * Sprawdza czy użytkownik może edytować stronę WWW
 */
export const canEditWebsite = (employee: PermissionEmployee): boolean => {
  if (!employee) return false;
  if (isAdmin(employee)) return true;
  // if(employee.permissions?.includes('website_manage')) return true;
  return hasPermission(employee, 'website_edit') || hasPermission(employee, 'page_manage');
};
