# Quick Start Guide 🚀

## Prerequisites Check

Before starting, you need **Node.js 18+** installed.

**Check if installed:**
```powershell
node --version
```

**If not installed:** Follow the [INSTALLATION_GUIDE.md](INSTALLATION_GUIDE.md) first.

## 3-Step Setup

### 1️⃣ Install Dependencies
```powershell
npm install
```
⏱️ Takes 2-5 minutes

### 2️⃣ Start Server
```powershell
npm run dev
```
✅ Opens on http://localhost:3000

### 3️⃣ Run Demo
1. Click **"Network Map"** in sidebar
2. Click **"Run Demo Scenario"** button
3. Watch the magic! ✨

## What You'll See

### Dashboard View
- 📊 Network health: 68%
- 🚨 5 detected faults
- 🏢 4 affected buildings
- ⚠️ 3 active critical alerts

### Network Map View (Most Important!)
- 🗺️ Interactive campus water topology
- 🟢 Green = Healthy pipelines
- 🔴 Red = Faulty pipelines  
- 🟠 Orange = Warning conditions
- ⚪ Grey = Isolated components

### Demo Scenario Flow
1. **Normal State** → Network looks healthy
2. **Fault Injection** → East Wing Riser A develops rupture
3. **Cascading Effects** → Chemistry Lab loses pressure, washrooms overflow
4. **Root Cause** → System highlights suspected pipeline fault
5. **What-If Analysis** → Simulate valve isolation impact
6. **Critical Warning** → Alert: "Chemistry Lab will lose water supply"

## Key Features to Test

### ✅ Interactive Network Map
- Zoom: Mouse wheel
- Pan: Click and drag
- Select: Click any node
- Filter: Dropdown in top-left

### ✅ Valve Isolation Simulator
1. Click any valve (⚙️ icon)
2. Panel opens on right
3. Click "SIMULATE VALVE ISOLATION"
4. See predicted impact
5. Notice critical facility warnings

### ✅ Fault Management
- Navigate to "Fault Alerts"
- Filter by severity: Critical, High, Medium, Low
- Search by description
- View affected buildings

### ✅ Analytics Dashboard
- View pressure trends
- Monitor flow rates
- See fault occurrence patterns
- Pipeline status distribution

## Demo Mode Explained

The app runs in **DEMO MODE** by default:
- Uses realistic mock data
- No backend required
- Perfect for testing and presentations
- Yellow "DEMO MODE" badge in header

**To connect real backend:**
1. Edit `.env` file
2. Set `VITE_DEMO_MODE=false`
3. Update API URLs
4. Restart dev server

## Project Structure Overview

```
├── src/
│   ├── components/        # Reusable UI components
│   │   ├── common/       # Buttons, Cards, Badges
│   │   ├── layout/       # Sidebar, TopNav
│   │   ├── topology/     # Network map visualization
│   │   ├── simulation/   # Valve isolation panel
│   │   └── alerts/       # Fault alert cards
│   ├── pages/            # Main app pages
│   │   ├── Dashboard.tsx
│   │   ├── NetworkMapPage.tsx
│   │   ├── FaultManagement.tsx
│   │   └── Analytics.tsx
│   ├── services/         # API & mock data
│   ├── hooks/            # Custom React hooks
│   ├── types/            # TypeScript definitions
│   └── utils/            # Helper functions
```

## Common Questions

**Q: How do I stop the server?**
A: Press `Ctrl+C` in the terminal

**Q: Can I change the port?**
A: Yes, edit `vite.config.ts` and change `server.port`

**Q: Is the valve control real?**
A: No! This is a **simulation and monitoring tool**. It does NOT control physical valves.

**Q: What if I see errors?**
A: Check:
1. Node.js version (`node --version`)
2. All dependencies installed (`npm install`)
3. Browser console (F12) for details
4. README.md troubleshooting section

**Q: Where's the backend?**
A: This is frontend only. Backend integration points are ready in `src/services/api.ts`

## Next Steps

1. ✅ Explore all 4 pages (Dashboard, Network Map, Faults, Analytics)
2. ✅ Test valve simulation with different valves
3. ✅ Read README.md for detailed documentation
4. ✅ Check INSTALLATION_GUIDE.md for deployment info
5. ✅ Review code in `src/` to understand architecture

## Production Build

When ready for production:
```powershell
npm run build
```

Output in `dist/` folder is ready to deploy!

---

## 🎓 Learning Resources

- **React Flow Docs:** https://reactflow.dev/
- **Tailwind CSS:** https://tailwindcss.com/
- **TypeScript:** https://www.typescriptlang.org/
- **Recharts:** https://recharts.org/

---

**Enjoy your water network monitoring dashboard! 💧🏢**

Questions? Check the README.md for detailed information.
