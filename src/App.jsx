import { lazy, Suspense } from 'react'
import { createBrowserRouter, Link, Navigate, Outlet, RouterProvider, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './app/auth'
import { PrintProvider } from './app/printing'
import { EXPENSE_PERMS, REPORT_PERMS } from './app/menu'
import Shell from './app/Shell'
import { Card, Loading, ToastProvider } from './app/ui'
import Login from './pages/Login'
import Home from './pages/Home'
import OrderEntry from './pages/OrderEntry'

// the counter's everyday screens load at once; the rest load the first time they are opened
const Orders = lazy(() => import('./pages/Orders'))
const OrderDetail = lazy(() => import('./pages/OrderDetail'))
const Dispatch = lazy(() => import('./pages/Dispatch'))
const TripDetail = lazy(() => import('./pages/TripDetail'))
const Customers = lazy(() => import('./pages/Customers'))
const CustomerForm = lazy(() => import('./pages/CustomerForm'))
const Payments = lazy(() => import('./pages/Payments'))
const Expenses = lazy(() => import('./pages/Expenses'))
const Products = lazy(() => import('./pages/Products'))
const Fleet = lazy(() => import('./pages/Fleet'))
const Employees = lazy(() => import('./pages/Employees'))
const Reports = lazy(() => import('./pages/Reports'))
const Settings = lazy(() => import('./pages/Settings'))

function SignedIn() {
  const { ready, user } = useAuth()
  const location = useLocation()
  if (!ready) return <div style={{ paddingTop: '30vh' }}><Loading label="Opening…" /></div>
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return <Shell />
}

function OwnerOnly() {
  const { isOwner } = useAuth()
  return isOwner ? <Outlet /> : <Navigate to="/" replace />
}

const need = (perms, what, children, module) => ({ element: <Need perms={perms} what={what} module={module} />, children })

/** Pages behind a permission (core/permissions.py): shown when the login has any one of `perms` — and, for a page of
 *  a module, when the company's plan includes it (core/plans.py). */
function Need({ perms, what, module }) {
  const { can, has, plan } = useAuth()
  if (module && !has(module)) {
    return (
      <Card title="Not in your plan" className="mt">
        <p className="muted">Your company{plan?.plan ? `’s ${plan.plan} plan` : '’s plan'} does not include this page. Ask ApoCorp to add it.</p>
        <p style={{ marginTop: 12 }}><Link to="/">Back to Home</Link></p>
      </Card>
    )
  }
  if (perms.some(can)) return <Outlet />
  return (
    <Card title="Not allowed" className="mt">
      <p className="muted">The owner has not allowed you to {what}. Ask the owner if you need it.</p>
      <p style={{ marginTop: 12 }}><Link to="/">Back to Home</Link></p>
    </Card>
  )
}

const page = (Component) => (
  <Suspense fallback={<Loading />}><Component /></Suspense>
)

// focus: the page has its own save bar at the bottom, so the tablet quick bar steps aside
const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  {
    element: <SignedIn />,
    children: [
      { path: '/', element: <Home /> },
      need(['sales.view_salesorder'], 'see orders', [
        { path: '/orders', element: page(Orders) },
        { path: '/orders/:id', element: page(OrderDetail) },
      ]),
      need(['sales.add_salesorder'], 'take new orders', [{ path: '/orders/new', element: <OrderEntry />, handle: { focus: true } }]),
      need(['sales.change_salesorder'], 'change orders', [{ path: '/orders/:id/edit', element: <OrderEntry />, handle: { focus: true } }]),
      need(['masters.view_customer'], 'see customers', [
        { path: '/customers', element: page(Customers) },
        { path: '/customers/:id', element: page(CustomerForm), handle: { focus: true } },
      ]),
      need(['masters.add_customer'], 'add customers', [{ path: '/customers/new', element: page(CustomerForm), handle: { focus: true } }]),
      need(['logistics.view_dispatch'], 'see the dispatch desk', [
        { path: '/dispatch', element: page(Dispatch) },
        { path: '/dispatch/trips/:id', element: page(TripDetail) },
      ], 'dispatch'),
      need(['ledger.view_payment', 'ledger.hand_over_payment'], 'see payments', [{ path: '/payments', element: page(Payments) }], 'payments'),
      need(EXPENSE_PERMS, 'see expenses', [{ path: '/expenses', element: page(Expenses) }], 'expenses'),
      need(REPORT_PERMS, 'see reports', [{ path: '/reports', element: page(Reports) }], 'reports'),
      need(['masters.view_product'], 'see the products page', [{ path: '/products', element: page(Products) }]),
      need(['masters.view_driver'], 'see drivers and vehicles', [{ path: '/fleet', element: page(Fleet) }]),
      need(['masters.view_employee'], 'see employees', [{ path: '/employees', element: page(Employees) }]),
      {
        element: <OwnerOnly />,
        children: [
          { path: '/settings', element: page(Settings), handle: { focus: true } },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
])

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <PrintProvider>
          <RouterProvider router={router} />
        </PrintProvider>
      </ToastProvider>
    </AuthProvider>
  )
}
