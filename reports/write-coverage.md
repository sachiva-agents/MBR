# Write coverage by handler

Observed 2xx responses in isolated runs. Printer dispatch, backup clients and device I/O were simulated. A success status alone does not assert persisted values.

Method | Paths | Successful paths
---|---|---
POST | /api/auth/login | /api/auth/login
POST | /api/auth/register | /api/auth/register
PUT | /api/users/me | /api/users/me
PUT | /api/users/me/phone | /api/users/me/phone
POST | /api/users/change-password | /api/users/change-password
PUT | /api/users/me/avatar | /api/users/me/avatar
POST | /api/users | /api/users
DELETE | /api/users/:id | /api/users/:id
PUT | /api/users/:id | /api/users/:id
POST | /api/hotel/guest, /api/booking/guest | /api/hotel/guest, /api/booking/guest
POST | /api/hotel/other-booking/:id, /api/booking/other-booking/:id | /api/hotel/other-booking/:id, /api/booking/other-booking/:id
POST | /api/hotel/reference/:id, /api/booking/reference/:id | /api/hotel/reference/:id, /api/booking/reference/:id
POST | /api/hotel/company/:id, /api/booking/company/:id | /api/hotel/company/:id, /api/booking/company/:id
POST | /api/hotel/pax/:id, /api/booking/pax/:id | /api/hotel/pax/:id, /api/booking/pax/:id
POST | /api/hotel/room-tariff/:id, /api/booking/room-tariff/:id | /api/hotel/room-tariff/:id, /api/booking/room-tariff/:id
POST | /api/hotel/advance/:id, /api/booking/advance/:id | /api/hotel/advance/:id, /api/booking/advance/:id
PUT | /api/hotel/booking/:id, /api/booking/booking/:id | /api/hotel/booking/:id, /api/booking/booking/:id
PUT | /api/hotel/full-booking/:id, /api/booking/full-booking/:id | /api/hotel/full-booking/:id, /api/booking/full-booking/:id
PUT | /api/hotel/check-in/:id, /api/booking/check-in/:id | /api/hotel/check-in/:id, /api/booking/check-in/:id
PUT | /api/hotel/check-out/:id, /api/booking/check-out/:id | /api/hotel/check-out/:id, /api/booking/check-out/:id
PUT | /api/hotel/cancel/:id, /api/booking/cancel/:id | /api/hotel/cancel/:id, /api/booking/cancel/:id
PUT | /api/hotel/rooms/category/:id/price, /api/booking/rooms/category/:id/price | /api/hotel/rooms/category/:id/price, /api/booking/rooms/category/:id/price
PUT | /api/hotel/rooms/state/:roomNumber, /api/booking/rooms/state/:roomNumber | /api/hotel/rooms/state/:roomNumber, /api/booking/rooms/state/:roomNumber
POST | /api/hotel/rooms/validate-availability, /api/booking/rooms/validate-availability | /api/hotel/rooms/validate-availability, /api/booking/rooms/validate-availability
DELETE | /api/hotel/rooms/:roomNumber, /api/booking/rooms/:roomNumber | /api/hotel/rooms/:roomNumber, /api/booking/rooms/:roomNumber
POST | /api/hotel/rooms, /api/booking/rooms | /api/hotel/rooms, /api/booking/rooms
POST | /api/hotel/refund/:id, /api/booking/refund/:id | /api/hotel/refund/:id, /api/booking/refund/:id
POST | /api/hotel/folio/:bookingId, /api/booking/folio/:bookingId | /api/hotel/folio/:bookingId, /api/booking/folio/:bookingId
DELETE | /api/hotel/folio/entry/:entryId, /api/booking/folio/entry/:entryId | /api/hotel/folio/entry/:entryId, /api/booking/folio/entry/:entryId
POST | /api/hotel/room-blocks, /api/hotel/room-block, /api/booking/room-blocks, /api/booking/room-block | /api/hotel/room-blocks, /api/hotel/room-block, /api/booking/room-blocks, /api/booking/room-block
PUT | /api/hotel/room-blocks/:id, /api/hotel/room-block/:id, /api/booking/room-blocks/:id, /api/booking/room-block/:id | /api/hotel/room-blocks/:id, /api/hotel/room-block/:id, /api/booking/room-blocks/:id, /api/booking/room-block/:id
POST | /api/hotel/guest-documents/:bookingId, /api/booking/guest-documents/:bookingId | /api/hotel/guest-documents/:bookingId, /api/booking/guest-documents/:bookingId
DELETE | /api/hotel/guest-documents/:bookingId/:documentId, /api/booking/guest-documents/:bookingId/:documentId | /api/hotel/guest-documents/:bookingId/:documentId, /api/booking/guest-documents/:bookingId/:documentId
PUT | /api/hotel/guest/phone/:bookingId, /api/booking/guest/phone/:bookingId | /api/hotel/guest/phone/:bookingId, /api/booking/guest/phone/:bookingId
POST | /api/hotel/invoice/pdf, /api/booking/invoice/pdf | /api/hotel/invoice/pdf, /api/booking/invoice/pdf
POST | /api/hotel/group-booking, /api/booking/group-booking | /api/hotel/group-booking, /api/booking/group-booking
POST | /api/hotel/notify/:bookingId, /api/booking/notify/:bookingId | /api/hotel/notify/:bookingId, /api/booking/notify/:bookingId
POST | /api/restaurant/tables | /api/restaurant/tables
PUT | /api/restaurant/tables/:id | /api/restaurant/tables/:id
DELETE | /api/restaurant/tables/:id | /api/restaurant/tables/:id
POST | /api/restaurant/menu | /api/restaurant/menu
PUT | /api/restaurant/menu/:id | /api/restaurant/menu/:id
DELETE | /api/restaurant/menu/:id | /api/restaurant/menu/:id
POST | /api/restaurant/item-action-requests | /api/restaurant/item-action-requests
PUT | /api/restaurant/item-action-requests/:id/review | /api/restaurant/item-action-requests/:id/review
POST | /api/restaurant/order/add | /api/restaurant/order/add
PUT | /api/restaurant/order/:orderId | /api/restaurant/order/:orderId
DELETE | /api/restaurant/order/:orderId | /api/restaurant/order/:orderId
PUT | /api/restaurant/order/:tableNumber/pay | /api/restaurant/order/:tableNumber/pay
POST | /api/restaurant/bill | /api/restaurant/bill
POST | /api/restaurant/bill/:id/charge-to-room | /api/restaurant/bill/:id/charge-to-room
POST | /api/restaurant/bill/charge-to-room | /api/restaurant/bill/charge-to-room
POST | /api/restaurant/bill/:id/pay | /api/restaurant/bill/:id/pay
POST | /api/restaurant/bill/pay | /api/restaurant/bill/pay
POST | /api/restaurant/split-bills | /api/restaurant/split-bills
POST | /api/restaurant/split-bills/:id/charge-to-room | /api/restaurant/split-bills/:id/charge-to-room
POST | /api/restaurant/split-bills/charge-to-room | /api/restaurant/split-bills/charge-to-room
POST | /api/restaurant/invoice/send-whatsapp/:billId | /api/restaurant/invoice/send-whatsapp/:billId
POST | /api/web/dining/reservations, /api/dining/reservations | /api/web/dining/reservations, /api/dining/reservations
PATCH | /api/web/dining/reservations/:code/cancel, /api/dining/reservations/:code/cancel | /api/web/dining/reservations/:code/cancel, /api/dining/reservations/:code/cancel
PATCH | /api/web/dining/admin/reservations/:id/confirm, /api/dining/admin/reservations/:id/confirm | /api/web/dining/admin/reservations/:id/confirm, /api/dining/admin/reservations/:id/confirm
PATCH | /api/web/dining/admin/reservations/:id/assign-table, /api/dining/admin/reservations/:id/assign-table | /api/web/dining/admin/reservations/:id/assign-table, /api/dining/admin/reservations/:id/assign-table
PATCH | /api/web/dining/admin/reservations/:id/seat, /api/dining/admin/reservations/:id/seat | /api/web/dining/admin/reservations/:id/seat, /api/dining/admin/reservations/:id/seat
PATCH | /api/web/dining/admin/reservations/:id/no-show, /api/dining/admin/reservations/:id/no-show | /api/web/dining/admin/reservations/:id/no-show, /api/dining/admin/reservations/:id/no-show
POST | /api/room-service/rooms, /api/roomservice/rooms | /api/room-service/rooms, /api/roomservice/rooms
POST | /api/room-service/menu, /api/roomservice/menu | /api/room-service/menu, /api/roomservice/menu
DELETE | /api/room-service/menu/:id, /api/roomservice/menu/:id | /api/room-service/menu/:id, /api/roomservice/menu/:id
POST | /api/room-service/order/add, /api/roomservice/order/add | /api/room-service/order/add, /api/roomservice/order/add
PUT | /api/room-service/order/:roomNumber/pay, /api/roomservice/order/:roomNumber/pay | /api/room-service/order/:roomNumber/pay, /api/roomservice/order/:roomNumber/pay
POST | /api/room-service/bill, /api/roomservice/bill | /api/room-service/bill, /api/roomservice/bill
PUT | /api/room-service/order/:orderId/status, /api/roomservice/order/:orderId/status | /api/room-service/order/:orderId/status, /api/roomservice/order/:orderId/status
POST | /api/room-service-delivery/assign-waiter | /api/room-service-delivery/assign-waiter
POST | /api/room-service-delivery/mark-delivered/:assignmentId | /api/room-service-delivery/mark-delivered/:assignmentId
POST | /api/room-service-delivery/cancel | /api/room-service-delivery/cancel
PATCH | /api/waiter/orders/:id/pickup | /api/waiter/orders/:id/pickup
PATCH | /api/waiter/orders/:id/served | /api/waiter/orders/:id/served
POST | /api/waiter/release-lock | /api/waiter/release-lock
PUT | /api/accounts/transactions/:id | /api/accounts/transactions/:id
DELETE | /api/accounts/transactions/:id | /api/accounts/transactions/:id
POST | /api/accounts/income | /api/accounts/income
POST | /api/accounts/expense | /api/accounts/expense
POST | /api/accounts/reconciliation/match | /api/accounts/reconciliation/match
POST | /api/accounts/reconciliation/unmatch | /api/accounts/reconciliation/unmatch
POST | /api/accounts/settle-pending-bill | /api/accounts/settle-pending-bill
POST | /api/accounts/bank-ledger | /api/accounts/bank-ledger
PUT | /api/accounts/bank-ledger/:id | /api/accounts/bank-ledger/:id
DELETE | /api/accounts/bank-ledger/:id | /api/accounts/bank-ledger/:id
POST | /api/accounts/petty-cash | /api/accounts/petty-cash
PUT | /api/accounts/petty-cash/:id | /api/accounts/petty-cash/:id
DELETE | /api/accounts/petty-cash/:id | /api/accounts/petty-cash/:id
POST | /api/accounts/gst-returns | /api/accounts/gst-returns
PUT | /api/accounts/gst-returns/:id | /api/accounts/gst-returns/:id
DELETE | /api/accounts/gst-returns/:id | /api/accounts/gst-returns/:id
POST | /api/accounts/vendor-payments | /api/accounts/vendor-payments
PUT | /api/accounts/vendor-payments/:id | /api/accounts/vendor-payments/:id
DELETE | /api/accounts/vendor-payments/:id | /api/accounts/vendor-payments/:id
POST | /api/accounts/purchase-orders | /api/accounts/purchase-orders
PUT | /api/accounts/purchase-orders/:id | /api/accounts/purchase-orders/:id
DELETE | /api/accounts/purchase-orders/:id | /api/accounts/purchase-orders/:id
POST | /api/accounts/payroll | /api/accounts/payroll
PUT | /api/accounts/payroll/:id | /api/accounts/payroll/:id
DELETE | /api/accounts/payroll/:id | /api/accounts/payroll/:id
POST | /api/accounts/profit-centers | /api/accounts/profit-centers
PUT | /api/accounts/profit-centers/:id | /api/accounts/profit-centers/:id
DELETE | /api/accounts/profit-centers/:id | /api/accounts/profit-centers/:id
POST | /api/accounts/payment-settings | /api/accounts/payment-settings
PUT | /api/accounts/payment-settings/:id | /api/accounts/payment-settings/:id
DELETE | /api/accounts/payment-settings/:id | /api/accounts/payment-settings/:id
PUT | /api/banquet/config | /api/banquet/config
POST | /api/banquet | /api/banquet
PUT | /api/banquet/:id | /api/banquet/:id
PUT | /api/banquet/:id/cancel | /api/banquet/:id/cancel
PUT | /api/banquet/:id/refund | /api/banquet/:id/refund
DELETE | /api/banquet/:id | /api/banquet/:id
PUT | /api/banquet/:id/complete | /api/banquet/:id/complete
PUT | /api/banquet/:id/bill | /api/banquet/:id/bill
POST | /api/banquet/halls | /api/banquet/halls
PUT | /api/banquet/halls/:id | /api/banquet/halls/:id
DELETE | /api/banquet/halls/:id | /api/banquet/halls/:id
POST | /api/banquet/invoice/send-whatsapp/:bookingId | /api/banquet/invoice/send-whatsapp/:bookingId
POST | /api/attendance | /api/attendance
POST | /api/attendance/mark | /api/attendance/mark
POST | /api/attendance/mark-own | /api/attendance/mark-own
POST | /api/attendance/mark-holiday | /api/attendance/mark-holiday
DELETE | /api/attendance/holidays/:date | /api/attendance/holidays/:date
PUT | /api/attendance/:id | /api/attendance/:id
PATCH | /api/attendance/:id | /api/attendance/:id
DELETE | /api/attendance/:id | /api/attendance/:id
POST | /api/zk/machines | /api/zk/machines
PUT | /api/zk/machines/:id | /api/zk/machines/:id
DELETE | /api/zk/machines/:id | /api/zk/machines/:id
POST | /api/zk/machines/:id/test-connection | /api/zk/machines/:id/test-connection
POST | /api/zk/machines/:id/verify-time | /api/zk/machines/:id/verify-time
POST | /api/zk/machines/:id/set-time | /api/zk/machines/:id/set-time
POST | /api/zk/machines/:id/device-users | /api/zk/machines/:id/device-users
POST | /api/zk/machines/:id/sync | /api/zk/machines/:id/sync
POST | /api/zk/badge-map | /api/zk/badge-map
DELETE | /api/zk/badge-map/:deviceUserId | /api/zk/badge-map/:deviceUserId
POST | /api/assignments | /api/assignments
PUT | /api/assignments/:id | /api/assignments/:id
PATCH | /api/assignments/:id/status | /api/assignments/:id/status
DELETE | /api/assignments/:id | /api/assignments/:id
POST | /api/token/create | /api/token/create
POST | /api/token/item | /api/token/item
PUT | /api/token/item | /api/token/item
DELETE | /api/token/item/:id | /api/token/item/:id
PUT | /api/token/close/:table | /api/token/close/:table
POST | /api/payment | /api/payment
POST | /api/invoices/create, /api/invoice/create | /api/invoices/create, /api/invoice/create
PUT | /api/invoices/update/:id, /api/invoice/update/:id | /api/invoices/update/:id, /api/invoice/update/:id
PATCH | /api/invoices/payment-status/:id, /api/invoice/payment-status/:id | /api/invoices/payment-status/:id, /api/invoice/payment-status/:id
POST | /api/kitchen/order | /api/kitchen/order
PUT | /api/kitchen/orders/:id | /api/kitchen/orders/:id
PUT | /api/kitchen/orders/:id/save | /api/kitchen/orders/:id/save
PUT | /api/kitchen/orders/:id/cancel | /api/kitchen/orders/:id/cancel
DELETE | /api/kitchen/orders/:id | /api/kitchen/orders/:id
PUT | /api/chef/orders/:id/status | /api/chef/orders/:id/status
PUT | /api/chef/orders/:id/cancel | /api/chef/orders/:id/cancel
PUT | /api/chef/orders/:id/save | /api/chef/orders/:id/save
DELETE | /api/chef/orders/:id | /api/chef/orders/:id
POST | /api/chef/notifications/:id/read | /api/chef/notifications/:id/read
POST | /api/chef/notifications/mark-all-read | /api/chef/notifications/mark-all-read
POST | /api/chef/notifications | /api/chef/notifications
DELETE | /api/chef/notifications/:id | /api/chef/notifications/:id
POST | /api/notifications/:id/read, /api/notification/:id/read | /api/notifications/:id/read, /api/notification/:id/read
POST | /api/notifications/mark-all-read, /api/notification/mark-all-read | /api/notifications/mark-all-read, /api/notification/mark-all-read
POST | /api/notifications, /api/notification | /api/notifications, /api/notification
DELETE | /api/notifications/:id, /api/notification/:id | /api/notifications/:id, /api/notification/:id
POST | /api/inventory/waste | /api/inventory/waste
PUT | /api/inventory/waste/:id | /api/inventory/waste/:id
DELETE | /api/inventory/waste/:id | /api/inventory/waste/:id
POST | /api/inventory/purchase-orders | /api/inventory/purchase-orders
PUT | /api/inventory/purchase-orders/:id | /api/inventory/purchase-orders/:id
DELETE | /api/inventory/purchase-orders/:id | /api/inventory/purchase-orders/:id
POST | /api/inventory/vendor-inwards | /api/inventory/vendor-inwards
PUT | /api/inventory/vendor-inwards/:id | /api/inventory/vendor-inwards/:id
DELETE | /api/inventory/vendor-inwards/:id | /api/inventory/vendor-inwards/:id
POST | /api/inventory/vendor-payments | /api/inventory/vendor-payments
PUT | /api/inventory/vendor-payments/:id | /api/inventory/vendor-payments/:id
DELETE | /api/inventory/vendor-payments/:id | /api/inventory/vendor-payments/:id
POST | /api/inventory/audit | /api/inventory/audit
POST | /api/inventory/transfers | /api/inventory/transfers
PUT | /api/inventory/transfers/:id | /api/inventory/transfers/:id
DELETE | /api/inventory/transfers/:id | /api/inventory/transfers/:id
POST | /api/inventory/chef-issues | /api/inventory/chef-issues
PUT | /api/inventory/chef-issues/:id/return | /api/inventory/chef-issues/:id/return
POST | /api/inventory/purchases | /api/inventory/purchases
POST | /api/inventory/stock | /api/inventory/stock
POST | /api/inventory/stock-action | /api/inventory/stock-action
POST | /api/inventory | /api/inventory
PUT | /api/inventory/:id | /api/inventory/:id
DELETE | /api/inventory/:id | /api/inventory/:id
POST | /api/inventory-masters/:sectionKey | /api/inventory-masters/:sectionKey
PUT | /api/inventory-masters/:sectionKey/:id | /api/inventory-masters/:sectionKey/:id
DELETE | /api/inventory-masters/:sectionKey/:id | /api/inventory-masters/:sectionKey/:id
POST | /api/menu-recipes/menu/:menuItemId | /api/menu-recipes/menu/:menuItemId
PUT | /api/menu-recipes/recipes/:recipeRowId | /api/menu-recipes/recipes/:recipeRowId
DELETE | /api/menu-recipes/recipes/:recipeRowId | /api/menu-recipes/recipes/:recipeRowId
POST | /api/menu-recipes/preview-consumption | /api/menu-recipes/preview-consumption
POST | /api/menu-recipes/apply-consumption | /api/menu-recipes/apply-consumption
PUT | /api/settings | /api/settings
POST | /api/settings/test-connection | /api/settings/test-connection
PUT | /api/backups/settings | /api/backups/settings
POST | /api/backups/run | /api/backups/run
POST | /api/backups/restore | /api/backups/restore
POST | /api/housekeeping | /api/housekeeping
PUT | /api/housekeeping/:id | /api/housekeeping/:id
PUT | /api/housekeeping/status/:id | /api/housekeeping/status/:id
PUT | /api/housekeeping/assignee/:id | /api/housekeeping/assignee/:id
DELETE | /api/housekeeping/:id | /api/housekeeping/:id
POST | /api/housekeeping/parameters | /api/housekeeping/parameters
POST | /api/housekeeping/message | /api/housekeeping/message
PUT | /api/housekeeping/notifications/:id/complete | /api/housekeeping/notifications/:id/complete
POST | /api/housekeeping/amenities | /api/housekeeping/amenities
DELETE | /api/housekeeping/amenities/:id | /api/housekeeping/amenities/:id
POST | /api/housekeeping/inspections | /api/housekeeping/inspections
POST | /api/housekeeping/lost-found | /api/housekeeping/lost-found
PUT | /api/housekeeping/lost-found/:id | /api/housekeeping/lost-found/:id
DELETE | /api/housekeeping/lost-found/:id | /api/housekeeping/lost-found/:id
POST | /api/housekeeping/roster | /api/housekeeping/roster
POST | /api/housekeeping/costing | /api/housekeeping/costing
POST | /api/housekeeping/completed-cleaning | /api/housekeeping/completed-cleaning
POST | /api/salary/:userId | /api/salary/:userId
POST | /api/salary/:userId/recalculate | /api/salary/:userId/recalculate
POST | /api/employees, /api/employee | /api/employees, /api/employee
PUT | /api/employees/:id, /api/employee/:id | /api/employees/:id, /api/employee/:id
PATCH | /api/employees/:id, /api/employee/:id | /api/employees/:id, /api/employee/:id
DELETE | /api/employees/:id, /api/employee/:id | /api/employees/:id, /api/employee/:id
POST | /api/roles | /api/roles
PATCH | /api/roles/:id | /api/roles/:id
PUT | /api/roles/:id | /api/roles/:id
DELETE | /api/roles/:id | /api/roles/:id
PUT | /api/roles/:id/permissions | /api/roles/:id/permissions
POST | /api/payroll/payments | /api/payroll/payments
PATCH | /api/payroll/payments/:id | /api/payroll/payments/:id
POST | /api/payroll/payments/:id/mark-paid | /api/payroll/payments/:id/mark-paid
POST | /api/print/queue | /api/print/queue
POST | /api/print/reprint | /api/print/reprint
DELETE | /api/print/queue/:jobId | /api/print/queue/:jobId
POST | /api/print/test | /api/print/test
