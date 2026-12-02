> Tích hợp v0.8: xem README ở thư mục SE để chạy chung, nạp tài khoản mẫu và kiểm thử. Trang quản lý chính là `/smw/`; `/manager.html` chuyển tới đó.

# Pegasus Business E-commerce Website 2.1

Vietnamese customer storefront for Project #003. The storefront uses the original BEW design and shared Pegasus logo with the existing BusinessEcommWeb API and MySQL model. The storefront, manager and employee interfaces in this copy can share the same catalog, store inventory and order records.

## Run locally

Use Node.js 20 or later and MySQL 8. Open a terminal in this folder.

```powershell
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
# Set DB_USER and DB_PASSWORD in .env for your MySQL instance.
npm.cmd run db:setup
npm.cmd start
```

Open [Pegasus](http://127.0.0.1:4318). Setup prepares the MySQL schema without inserting sample data. The shared staff and manager pages are at `/employee.html` and `/manager.html`.

BEW and the SMA bridge can run from this checkout. BEW setup creates the shared order, inventory, and warehouse-request tables without sample data. To process requests in the warehouse or use the dedicated SMW and BMW portals, run the corresponding services against the same MySQL schema.

Pending reservations for unpaid orders expire after `BEW_RESERVATION_MINUTES` (default 30). Checkout quotes and submitted orders use the same pricing rules. A manager processes returns and exchanges from the original order in SMW.

## Customer workflows

| Page | Customer workflow |
| --- | --- |
| `/tim-kiem` | Search by name, brand or SKU. Filter by category, brand or price and sort by price. The URL preserves the query and filters. |
| `/san-pham/:id` | View photos, specifications, price and branch stock. Open the Kingston SSD and switch from Quận 1 to Thủ Đức to compare availability. Sign in to add an available item. |
| `/gio-hang` | Edit quantities, remove items, select the branch and apply a voucher. Try `WELCOME10` on an eligible cart from 1.000.000 ₫. |
| `/thanh-toan` | Choose pickup or delivery, supply recipient details and select a payment method. The API verifies stock, pricing and voucher eligibility at submission. |
| `/thanh-toan/:code` | Try success or failure for Visa/Mastercard, bank transfer, VNPAY-QR, or MoMo. Enter `4242 4242 4242 4242` manually or use the demo-card button during checkout. Bank transfer displays the original BEW QR image for reference. VNPAY and MoMo use the existing bank-transfer category. The selected provider is remembered in the current browser tab. |
| `/dat-hang/:code` | Review the recorded order and open its details. COD goes straight to this page. |
| `/tai-khoan/don-hang`, `/tra-cuu`, `/don-hang/:code` | View order history, locate an order by code or phone number within your account, and send an eligible cancellation or return request. |

The cart is stored per customer on the current browser. Account, payment and order URLs require sign-in. Delivery status is simulated through store operations.

Run `npm.cmd test` for the existing API and business-rule tests. The integration suite creates and drops an isolated database and uses local port 3010.
