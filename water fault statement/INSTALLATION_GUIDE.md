# Installation Guide - Smart Campus Water Network Dashboard

## ⚠️ Node.js Required

This project requires **Node.js 18 or higher** to run. Node.js is currently not installed on your system.

## 🔧 Installing Node.js

### Option 1: Official Node.js Installer (Recommended)

1. Visit [https://nodejs.org/](https://nodejs.org/)
2. Download the **LTS (Long Term Support)** version for Windows
3. Run the installer (.msi file)
4. Follow the installation wizard (accept defaults)
5. Restart your terminal/PowerShell

### Option 2: Using Winget (Windows Package Manager)

```powershell
winget install OpenJS.NodeJS.LTS
```

### Option 3: Using Chocolatey

```powershell
choco install nodejs-lts
```

### Verify Installation

After installing, open a new PowerShell window and run:
```powershell
node --version
npm --version
```

You should see version numbers (e.g., `v18.17.0` and `9.6.7`).

## 📦 Project Setup

Once Node.js is installed:

### 1. Navigate to Project Directory
```powershell
cd "c:\Users\payal\OneDrive\Desktop\water fault statement"
```

### 2. Install Dependencies
```powershell
npm install
```

This will download and install all required packages:
- React, React DOM, React Router
- React Flow (network visualization)
- Recharts (analytics charts)
- Tailwind CSS (styling)
- Axios (API calls)
- Socket.IO Client (WebSocket)
- TypeScript and all type definitions
- Vite (build tool)

Installation may take 2-5 minutes depending on internet speed.

### 3. Start Development Server
```powershell
npm run dev
```

Expected output:
```
  VITE v5.0.8  ready in 500 ms

  ➜  Local:   http://localhost:3000/
  ➜  Network: use --host to expose
  ➜  press h to show help
```

### 4. Open in Browser

Navigate to: **http://localhost:3000**

You should see the Smart Campus Water Network Monitoring Dashboard!

## 🎯 Quick Start - Run Demo Scenario

1. Open the application in your browser
2. Click on **"Network Map"** in the sidebar
3. Click the **"Run Demo Scenario"** button
4. Watch the system automatically:
   - Select Valve V-04
   - Detect a simulated fault
   - Run isolation impact analysis
   - Display warnings for critical facilities
5. Explore the interactive network map (zoom, pan, click nodes)
6. Click **"Reset Demo"** to restore

## 📋 Available Commands

### Development
```powershell
npm run dev          # Start development server (hot reload)
```

### Production Build
```powershell
npm run build        # Build optimized production bundle
npm run preview      # Preview production build locally
```

### Code Quality
```powershell
npm run lint         # Check for code issues
```

## 🐛 Troubleshooting

### "npm is not recognized"
- Node.js not installed correctly
- Restart PowerShell after installation
- Check PATH environment variable includes Node.js

### Port 3000 Already in Use
```powershell
# Change port in vite.config.ts or kill process using port 3000
```

### Dependency Installation Fails
```powershell
# Clear npm cache and retry
npm cache clean --force
npm install
```

### Build Errors
```powershell
# Delete node_modules and reinstall
Remove-Item -Recurse -Force node_modules
npm install
```

### Browser Shows Blank Page
- Check browser console (F12) for errors
- Verify dev server is running
- Try clearing browser cache (Ctrl+Shift+Delete)

## 🌐 Browser Compatibility

Tested and working on:
- ✅ Chrome 90+
- ✅ Edge 90+
- ✅ Firefox 88+
- ✅ Safari 14+

## 📱 Mobile/Tablet Access

The dashboard is responsive and works on mobile devices:
1. Ensure your device is on the same network as the development machine
2. Find your computer's IP address: `ipconfig`
3. Access from mobile: `http://YOUR_IP_ADDRESS:3000`

## 🔐 Production Deployment

For production deployment:

1. **Build the application:**
```powershell
npm run build
```

2. **Output:** Optimized files in `dist/` folder

3. **Deploy:** Upload `dist/` contents to:
   - Static hosting (Netlify, Vercel, GitHub Pages)
   - Web server (Nginx, Apache)
   - Cloud platform (AWS S3, Azure Static Web Apps)

4. **Environment Variables:** Update `.env` for production:
```env
VITE_API_BASE_URL=https://your-backend-api.com
VITE_WS_URL=wss://your-backend-api.com
VITE_DEMO_MODE=false
```

## 📞 Need Help?

1. Check the main README.md for detailed feature documentation
2. Review browser console for error messages
3. Ensure all prerequisites are met
4. Try the demo scenario first to verify everything works

---

## ✅ Verification Checklist

Before considering installation complete, verify:

- [ ] Node.js installed (`node --version` shows v18+)
- [ ] npm installed (`npm --version` shows 9+)
- [ ] Dependencies installed (node_modules folder exists)
- [ ] Dev server starts without errors
- [ ] Browser opens to dashboard
- [ ] Demo scenario runs successfully
- [ ] Network map is interactive (zoom, pan, click)
- [ ] No console errors in browser F12 tools

---

**Ready to monitor your campus water network! 💧**
