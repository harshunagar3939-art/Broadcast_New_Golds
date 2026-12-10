# Gold's Gym – Broadcast Sender (MERN)

A web application to send promotional broadcasts and offers to Gold's Gym members via WhatsApp, SMS, or Test/Mock mode.

---

## Quick Start (Run the Project)

### 1. Ensure MongoDB is Running
Make sure MongoDB is running on your machine:
```powershell
Get-Service MongoDB
# If stopped, start it:
net start MongoDB
```

### 2. Run Both Frontend & Backend (One Command)
From the project root folder:
```bash
npm run dev
```
This runs both the backend server (on `http://localhost:5000`) and the Vite client (e.g. `http://localhost:5173` or `http://localhost:5175`).

> **Note on Frontend Port:** If port 5173 is already in use by another terminal/project on your computer, Vite automatically opens on the next available port (`5174` or `5175`). Check the terminal output for the exact URL.

---

## Alternative: Run in Separate Terminals

- **Backend only**:
  ```bash
  npm run dev:server
  ```
  Runs at: http://localhost:5000

- **Frontend only**:
  ```bash
  npm run dev:client
  ```

---

## Production Mode (Single Port 5000)

To build the React frontend and run everything from the Express server:
```bash
npm run build
npm start
```
Access the complete application at **http://localhost:5000**.

---

## Default Admin Credentials
- **Username**: `admin` (or `harsh`, `harsh@123`)
- **Password**: `harsh@123`

---

## Delivery Channels
- **mock**: Test mode (does not send real messages; logs broadcasts to history).
- **whatsapp**: WhatsApp connection via QR code scanning or Meta WhatsApp Cloud API credentials.
- **sms**: Requires Fast2SMS API key (`FAST2SMS_KEY` in `server/.env`).
