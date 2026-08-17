// Backward-compatible service name kept for existing imports/UI routes.
// V8.1 moved the actual model from commission-driven sales_staff to workforce-driven staff.
export { StaffService as SalesStaffService } from './staff.service.js';
export type { StaffRole, StaffStatus, StaffRow } from './staff.service.js';
