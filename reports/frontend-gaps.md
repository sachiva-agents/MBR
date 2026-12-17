# No direct caller identified by source scan

Grouped by purpose, including aliases. Review before adding UI controls. Absence of a caller does not establish obsolescence.

Purpose | Method | Paths
---|---|---
Administrative removal | DELETE | /api/attendance/:id
Administrative removal | DELETE | /api/employees/:id, /api/employee/:id
Administrative removal | DELETE | /api/hotel/folio/entry/:entryId, /api/booking/folio/entry/:entryId
Administrative removal | DELETE | /api/housekeeping/lost-found/:id
Administrative removal | DELETE | /api/notifications/:id, /api/notification/:id
Administrative removal | DELETE | /api/roles/:id
Alternate write or workflow action | PATCH | /api/attendance/:id
Alternate write or workflow action | PATCH | /api/invoices/payment-status/:id, /api/invoice/payment-status/:id
Alternate write or workflow action | PATCH | /api/payroll/payments/:id
Alternate write or workflow action | POST | /api/attendance/mark
Alternate write or workflow action | POST | /api/hotel/notify/:bookingId, /api/booking/notify/:bookingId
Alternate write or workflow action | POST | /api/hotel/rooms/validate-availability, /api/booking/rooms/validate-availability
Alternate write or workflow action | PUT | /api/attendance/:id
Alternate write or workflow action | PUT | /api/employees/:id, /api/employee/:id
Alternate write or workflow action | PUT | /api/hotel/booking/:id, /api/booking/booking/:id
Alternate write or workflow action | PUT | /api/roles/:id
Alternate write or workflow action | PUT | /api/users/me
Collection or summary | GET | /api/accounts
Collection or summary | GET | /api/attendance/payroll
Collection or summary | GET | /api/banquet/bookings
Collection or summary | GET | /api/banquet/config
Collection or summary | GET | /api/banquet/halls
Collection or summary | GET | /api/chef
Collection or summary | GET | /api/employees/attendance/employees, /api/employee/attendance/employees
Collection or summary | GET | /api/employees/employees, /api/employee/employees
Collection or summary | GET | /api/hotel, /api/booking
Collection or summary | GET | /api/hotel/communication, /api/booking/communication
Collection or summary | GET | /api/hotel/guests/search, /api/booking/guests/search
Collection or summary | GET | /api/hotel/room-tariff, /api/booking/room-tariff
Collection or summary | GET | /api/hotel/rooms, /api/booking/rooms
Collection or summary | GET | /api/hotel/rooms-availability, /api/booking/rooms-availability
Collection or summary | GET | /api/kitchen
Collection or summary | GET | /api/reports
Collection or summary | GET | /api/restaurant
Collection or summary | GET | /api/restaurant/bill
Collection or summary | GET | /api/restaurant/payment
Collection or summary | GET | /api/restaurant/payment-bills
Collection or summary | GET | /api/restaurant/room-items
Collection or summary | GET | /api/salary/employees
Individual record lookup | GET | /api/accounts/payment-settings/:id
Individual record lookup | GET | /api/accounts/transactions/:id
Individual record lookup | GET | /api/hotel/booking/:id, /api/booking/booking/:id
Individual record lookup | GET | /api/housekeeping/inspections/:id
Individual record lookup | GET | /api/payroll/payments/:id
Individual record lookup | GET | /api/roles/:id
Individual record lookup | GET | /api/salary/:userId
Individual record lookup | GET | /api/users/:id
Inventory operations | GET | /api/inventory/:id
Inventory operations | GET | /api/inventory/chef-issues/:id
Inventory operations | GET | /api/inventory/items
Inventory operations | GET | /api/inventory/menu-items
Inventory operations | GET | /api/inventory/menu-list
Inventory operations | GET | /api/inventory/reports
Inventory operations | GET | /api/inventory/vendors
Inventory operations | POST | /api/inventory/purchases
Inventory operations | POST | /api/inventory/stock
Inventory operations | POST | /api/inventory/stock-action
Kitchen and room service | DELETE | /api/chef/orders/:id
Kitchen and room service | DELETE | /api/room-service/menu/:id, /api/roomservice/menu/:id
Kitchen and room service | GET | /api/room-service/bill/:roomNumber, /api/roomservice/bill/:roomNumber
Kitchen and room service | GET | /api/room-service/order-items/:orderId, /api/roomservice/order-items/:orderId
Kitchen and room service | GET | /api/room-service/order/:roomNumber, /api/roomservice/order/:roomNumber
Kitchen and room service | PUT | /api/chef/orders/:id/cancel
Kitchen and room service | PUT | /api/chef/orders/:id/save
Kitchen and room service | PUT | /api/room-service/order/:orderId/status, /api/roomservice/order/:orderId/status
Permissions administration | GET | /api/roles/:id/permissions
Permissions administration | GET | /api/roles/permissions
Permissions administration | PUT | /api/roles/:id/permissions
Personal payroll | GET | /api/salary/me
Personal payroll | GET | /api/salary/me/attendance
Reporting and export | GET | /api/accounts/dashboard
Reporting and export | GET | /api/dashboard
Reporting and export | GET | /api/hotel/payment-history, /api/booking/payment-history
Reporting and export | GET | /api/invoices/:customerId/pdf, /api/invoice/:customerId/pdf
Reporting and export | GET | /api/report/daywise
Reporting and export | GET | /api/report/items
Reporting and export | GET | /api/reports/data
Service health | GET | /api/health
