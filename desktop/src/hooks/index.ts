// Time Entries
export {
  useTimeEntries,
  useTimeEntry,
  useTodayTimeEntries,
  useWeekTimeEntries,
  useMonthTimeEntries,
  useCreateTimeEntry,
  useUpdateTimeEntry,
  useDeleteTimeEntry,
} from './useTimeEntries';

// Absence Requests
export {
  useAbsenceRequests,
  useAbsenceRequest,
  usePendingAbsenceRequests,
  useCreateAbsenceRequest,
  useApproveAbsenceRequest,
  useRejectAbsenceRequest,
  useDeleteAbsenceRequest,
  useCalendarAbsences,
} from './useAbsenceRequests';

// Balances
export {
  useVacationBalance,
  useVacationBalancesForYears,
  useCurrentVacationBalance,
  useOvertimeBalance,
  useTotalOvertime,
  useRemainingVacationDays,
  useCurrentOvertimeStats,
  useDailyOvertime,
  useWeeklyOvertime,
  useOvertimeSummary,
} from './useBalances';

// Vacation Balance Admin
export {
  useVacationBalances,
  useVacationBalanceSummary,
  useUpsertVacationBalance,
  useUpdateVacationBalance,
  useDeleteVacationBalance,
  useBulkInitializeVacationBalances,
} from './useVacationBalanceAdmin';
export type { VacationBalanceSummary, VacationBalanceCreateInput, VacationBalanceUpdateInput } from './useVacationBalanceAdmin';

// Vacation Transactions (Kontoauszug)
export { useVacationTransactions } from './useVacationTransactions';
export type { VacationJournalEntry, VacationAccountStatement, VacationJournalAbsence, VacationTransactionType } from './useVacationTransactions';

// Overtime Admin
export {
  useAllUsersOvertime,
} from './useOvertimeAdmin';
export type { OvertimeSummary } from './useOvertimeAdmin';

// Users
export {
  useCurrentUser,
  useUsers,
  useUser,
  useActiveEmployees,
  useCreateUser,
  useUpdateUser,
  useDeleteUser,
  useReactivateUser,
} from './useUsers';

// Notifications
export {
  useNotifications,
  useUnreadNotifications,
  useInfiniteNotifications,
  useMarkNotificationRead,
  useMarkNotificationUnread,
  useMarkAllNotificationsRead,
  useDeleteNotification,
} from './useNotifications';

// Holidays
export {
  useHolidays,
  useCurrentYearHolidays,
  useMultiYearHolidays,
  isYearInHolidayWindow,
  getHolidayWindowYears,
  HOLIDAY_WINDOW_RADIUS_YEARS,
} from './useHolidays';

// Keyboard Shortcuts
export {
  useKeyboardShortcuts,
  useGlobalKeyboardShortcuts,
  useModalKeyboardShortcuts,
} from './useKeyboardShortcuts';

// Auto-Updater
export { useAutoUpdater } from './useAutoUpdater';
export type { UpdateState } from './useAutoUpdater';

// Connection Status
export { useConnectionStatus } from './useConnectionStatus';
export type { ConnectionStatus, ConnectionState } from './useConnectionStatus';

// Overtime Reports
export {
  useOvertimeReport,
  useOvertimeHistory,
  useOvertimeYearBreakdown,
  useAllUsersOvertimeReports,
} from './useOvertimeReports';
export type {
  OvertimeReportSummary,
  OvertimeHistoryEntry,
  OvertimeYearBreakdown,
} from './useOvertimeReports';

// WebSocket
export { useWebSocket } from './useWebSocket';
export type { WSEventType, WSEvent } from './useWebSocket';
