# Invoice Desk

A simple, secure invoice maker for Windows. Everything is stored on your own computer.
There is no internet account, no cloud and no monthly fee.

---

## Part 1: Build the installer (one time, about 10 minutes)

You only do this once, or again after the program is changed.

### Step 1: Install Node.js (the tool that builds the app)

1. Open https://nodejs.org in your browser.
2. Click the big green button marked **LTS** and run the downloaded file.
3. Click **Next** on every screen, then **Install**, then **Finish**. The default choices are fine.

(This computer already has Node.js 22, so you can skip this step here.)

### Step 2: Open PowerShell in the app folder

1. Open File Explorer and go to the folder `C:\inovice\InvoiceDesk`.
2. Click the address bar at the top, type `powershell` and press **Enter**.
   A blue or black window opens. This is PowerShell.

### Step 3: Download the parts the app needs

Type this and press **Enter**. Wait until the blinking cursor comes back (1 to 5 minutes):

```powershell
npm install
```

You may see yellow "WARN" lines. They are normal. Red "ERR!" lines are a problem: see "If something goes wrong" below.

### Step 4: Check that everything works (optional but recommended)

```powershell
npm test
```

You should see `# pass 59` and `# fail 0` near the end.

### Step 5: Build the installer

```powershell
npm run dist
```

This takes 1 to 5 minutes. When it is done, the installer is here:

`C:\inovice\InvoiceDesk\release\Invoice Desk Setup 1.0.0.exe`

---

## Part 2: Install the app

1. Double-click **Invoice Desk Setup 1.0.0.exe** (you can copy it to a USB stick to install on another laptop).
2. Windows may show a blue box **"Windows protected your PC"**. This happens because the installer is not
   "signed" with a paid certificate. Click **More info**, then **Run anyway**.
3. Choose where to install (the default is fine), click **Install**, then **Finish**.
4. Open **Invoice Desk** from the desktop shortcut or the Start menu.

## Part 3: First use

1. **Create the administrator account**: type your name, a username (for example `admin`) and a password of at
   least 8 characters. **Write the password down somewhere safe.** There is no "forgot password" email, because
   nothing is online.
2. Click **Settings** and replace the dummy company name, address, phone, email and the "YOUR LOGO" picture with
   your own. Click **Save settings**.
3. Click **Backup database** and save the backup file somewhere safe (a USB stick or your cloud folder).

## Everyday use

| I want to... | Do this |
|---|---|
| Make an invoice for a customer I already have | On the home screen, click the customer in the list, then type the items |
| Make an invoice for a new customer | Click **New Invoice** and type their details. They are saved for next time |
| Get the PDF | Click **Save & Download PDF**, choose a folder, click **Save** |
| Find an old invoice | **Past Invoices**, then type the number, customer name, company or an item |
| Send the same invoice again | **Past Invoices**, then **Download PDF** |
| Make a similar invoice | **Past Invoices**, then **Duplicate**. It gets a new number when saved |
| Download many PDFs at once | **Past Invoices** (or **Past Quotations**): tick the rows you want, or filter by status or date and tick the box in the table header to select all shown. Press **Download PDFs** and choose a folder. Each one is saved as its own PDF; a file already in that folder is never overwritten |
| Add a co-worker | **Settings**, then **Users**, then **Add user** (Staff can make invoices but cannot change settings) |

**Auto-lock:** after 10 minutes without use, the app locks itself. Type your password to continue; nothing you
typed is lost. You can change the minutes in Settings. You can also click **Lock** at the top at any time.

**Wrong password 5 times:** the app waits 1 minute before you can try again.

## Backups (important)

* **Settings → Backup database** saves one `.sqlite` file with everything: invoices, customers, settings and users.
* **Settings → Restore from backup** replaces everything with a backup. The app first shows what is in the backup
  and asks you to confirm. It also keeps a safety copy of your data from just before the restore.
* Your live data is stored here: `C:\Users\<your name>\AppData\Roaming\Invoice Desk\invoice-desk.sqlite`.
  Uninstalling the app does **not** delete it.

## If something goes wrong

* **`npm` is not recognized**: Node.js is not installed, or PowerShell was open before you installed it.
  Close PowerShell, open it again (Step 2) and retry.
* **`npm install` shows red ERR! lines about the network**: check the internet connection and run it again.
* **`npm run dist` fails**: run `npm install` again, then `npm run dist` again.
* **I forgot the administrator password**: another administrator can set a new one in Settings → Users. If you
  are the only administrator, restore a backup whose password you know.

---

## For a programmer (technical notes)

* **Stack:** Electron 45, React 19, Vite 8, SQLite through `sql.js` (WebAssembly, so nothing is compiled
  on install), `bcryptjs` (bcrypt, cost 11), `lucide-react` icons, packaged with `electron-builder` (NSIS).
* **Layout:**
  * `electron/main.js` starts the app; `electron/ipc.js` lists every command and the permission it needs;
    `electron/preload.js` exposes only that fixed list to the window.
  * `electron/services/*` holds the business rules (auth, settings, customers, invoices, backup). They do not
    use Electron, so `tests/services.test.js` tests them directly.
  * `electron/services/permissions.js` defines roles. To add a role, add it there (and to the role list in
    `src/screens/UsersSection.jsx`).
  * `electron/db/migrations.js` holds the schema. Never edit an old migration; add a new one at the end.
  * `electron/pdf/invoiceTemplate.js` is the PDF layout (HTML, printed by Chromium to a real PDF).
  * `src/` is the React window.
* **Security:** context isolation and sandbox on, no Node in the window, strict Content-Security-Policy,
  navigation and pop-ups blocked, every command checks the session, the idle timeout and the role in the main
  process, passwords are bcrypt-hashed, all SQL uses parameters, all user text is escaped in the PDF.
* **Commands:** `npm start` (build and run), `npm test` (rules), `npm run dist` (installer).
* **Click-through check (developer only):** set `INVOICEDESK_DATA_DIR` and `INVOICEDESK_SMOKE_DIR` to two empty
  folders and run `npx electron .`. The app clicks through every screen, saves screenshots and a sample PDF into
  the smoke folder and writes `smoke-log.txt`. Both variables are ignored by the installed app.
* **Logo and icons:** the MI Paver Blocks logo is `build/logo.png`. After changing it, run
  `npx electron tools/make-icons.js` to remake `build/icon.ico` (16 to 256 px, the "MI" mark on white), the
  pictures in `src/assets/` and `electron/assets/default-logo.jpg`, then `npm run dist`.
* **Uninstall / update keep the data:** the installer never deletes `%APPDATA%\Invoice Desk`. Keep
  `productName` and `build.appId` in `package.json` unchanged so a new installer updates the old one.
* **Not done yet:** code signing (removes the "Windows protected your PC" box; needs a paid certificate),
  automatic updates.
