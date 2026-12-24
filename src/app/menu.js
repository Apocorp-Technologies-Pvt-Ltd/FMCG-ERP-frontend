// app/menu.js — the side menu (also searched by Ctrl+K). `can(permission)`: a page the login may not use is left out
// of the menu (and its address shows "not allowed", see App.jsx); `has(module)`: so is a page the company's plan does
// not include (the Payments, Money with staff, Expenses and Reports pages go with their permissions, which the plan switches off).
export const anyReport = (can) => REPORT_PERMS.some(can)
export const REPORT_PERMS = ['reports.view_daily_sales', 'reports.view_sales_by_customer', 'reports.view_sales_by_product',
  'reports.view_delivery_status', 'reports.view_payments_report', 'reports.view_cans_report', 'reports.view_pending_payments',
  'reports.view_dues', 'reports.view_previous_balance', 'reports.view_cancelled_invoices', 'reports.view_credit_notes',
  'reports.view_van_stock', 'reports.view_invoice_register', 'reports.view_challan_register',
  'reports.view_pending_orders', 'reports.view_price_lists', 'reports.view_expenses']
export const EXPENSE_PERMS = ['ledger.add_expense', 'ledger.view_expense']

export function buildMenu(isOwner, counts = {}, can = () => true, has = () => true) {
  const setup = [
    can('masters.view_product') && { label: 'Products & rates', path: '/products', icon: 'products' },
    can('masters.view_driver') && { label: 'Drivers & vehicles', path: '/fleet', icon: 'driver' },
    can('masters.view_employee') && { label: 'Employees', path: '/employees', icon: 'user' },
    isOwner && { label: 'Settings & users', path: '/settings', icon: 'settings' },
  ].filter(Boolean)
  return [
    { section: 'Sales & Logistics' },
    { label: 'Home', path: '/', icon: 'home', exact: true },
    can('sales.add_salesorder') && { label: 'New order', path: '/orders/new', icon: 'plusCircle' },
    can('sales.view_salesorder') && { label: 'Orders', path: '/orders', icon: 'orders' },
    can('masters.view_customer') && { label: 'Customers', path: '/customers', icon: 'customers' },
    can('logistics.view_dispatch') && has('dispatch') && { label: 'Dispatch & delivery', path: '/dispatch', icon: 'truck', count: (counts.to_dispatch || 0) + (counts.to_collect || 0) },
    can('ledger.view_payment') && { label: 'Payments', path: '/payments', icon: 'wallet' },
    can('ledger.hand_over_payment') && { label: 'Money with staff', path: '/staff-money', icon: 'hand' },
    EXPENSE_PERMS.some(can) && has('expenses') && { label: 'Expenses', path: '/expenses', icon: 'receipt' },
    anyReport(can) && { label: 'Reports', path: '/reports', icon: 'reports' },
    ...(setup.length ? [{ section: 'Setup' }, ...setup] : []),
  ].filter(Boolean)
}
