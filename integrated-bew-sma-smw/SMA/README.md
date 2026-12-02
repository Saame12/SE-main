> Tích hợp v0.8: xem README ở thư mục SE. Bridge dùng chung MySQL; báo giá và xác nhận bill cùng thuật toán của BEW. Quản lý xác nhận Received/Finished tại SMW.

# Pegasus Store Management App

Vietnamese mobile app for sales employees in Project #003. Based on Project_Report.docx v0.6 (01/12/2026), especially UC-05 to UC-08 and the rules for in-store sales, promotions and personal KPI.

## Open in Expo Go

Use Node.js 22.13+ and Expo Go matching Expo SDK 58. Open PowerShell in this folder:

```powershell
npm.cmd install
npm.cmd start
```

Scan the QR code from a phone on the same Wi-Fi. On an Android emulator with Expo Go, press `a` in the terminal. On a physical iPhone, sign into the same Expo account in Expo CLI and Expo Go. See [Expo Go instructions](https://docs.expo.dev/get-started/start-developing/).


## Connect to the shared Project #003 backend

1. Run the `BEW` server with its MySQL database. The default URL on the computer is `http://127.0.0.1:4318`.
2. Run the app’s bridge in a separate PowerShell window.

```powershell
# For a physical phone on the same trusted test network:
$env:SMA_HOST='0.0.0.0'
npm.cmd run bridge
```

3. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_SMA_API_URL=http://YOUR_PC_LAN_IP:4320`. For the standard Android emulator, use `http://10.0.2.2:4320`. Restart Expo. Set `SMA_BEW_URL` on the bridge if BEW runs on a different local port.
4. Sign in with an employee account provisioned for the shared database.

The bridge uses BEW’s employee session, assigned store, available inventory, promotions, order history and commission. It sends confirmed counter orders to the existing shared POS endpoint. Approve receipt and finish orders in BEW’s `manager.html`. The standalone JSON-based StoreManagementWebsite needs a separate adapter to see these orders. The current BEW POS endpoint deducts stock atomically at confirmation. It uses the existing store inventory quantity field and has no separate reservation ledger.

Card and bank transfer/QR payments are simulated with a success or failure choice. Cash follows the existing manual confirmation workflow. The app does not ask for card details or document images. Conditional promotions require staff to record that the eligibility was checked in person. The LAN bridge is for local demo use with sample data.

Run `npm.cmd test` for the automated business-logic checks.
