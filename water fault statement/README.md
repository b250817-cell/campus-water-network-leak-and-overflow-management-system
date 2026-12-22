# Smart Campus Water Network Monitoring & Fault Isolation Dashboard

A professional, interactive web application for monitoring and managing institutional campus water distribution networks. This system helps maintenance teams visualize network topology, detect faults, isolate valves, and prevent critical facility water starvation.

## 🌊 Project Overview

Large institutional campuses have complex water distribution systems with:
- Multiple interconnected overhead reservoirs
- Shared water risers serving multiple buildings
- Interconnected pipelines creating cascading effects
- Critical facilities (labs, medical buildings) requiring uninterrupted supply

This dashboard provides:
- **Real-time network topology visualization** using interactive node-edge graphs
- **Fault detection and alerting** for pressure drops, ruptures, and anomalies
- **Valve isolation simulation** with "what-if" analysis
- **Critical facility protection** with warnings for academic blocks and laboratories
- **Historical analytics** for network performance trends

## ✨ Key Features

### 1. Interactive Network Topology Map
- Zoomable, pannable node-edge visualization using React Flow
- Color-coded pipeline segments (green=healthy, red=faulty, orange=warning, grey=isolated)
- Custom nodes for reservoirs, valves, junctions, buildings, washrooms, and risers
- Animated water flow indicators
- Real-time pressure and flow rate display
- Filter by component status
- Click nodes/edges for detailed information

### 2. Valve Isolation "What-If" Simulator
- Select any valve on the network map
- Preview isolation impact BEFORE taking action
- Identify affected pipelines and downstream buildings
- **Critical warnings** when academic blocks or laboratories will lose water
- Estimated pressure drops for affected nodes
- Safe simulation mode (no actual valve control)

### 3. Fault Detection & Alert Management
- Real-time fault alerts with severity levels (critical, high, medium, low)
- Categorized faults: branch rupture, pressure drop, overflow, riser anomaly
- Identify duplicate symptom reports vs. distinct faults
- Track affected buildings and suspected upstream locations
- Filter and search fault history
- Related fault detection to identify cascading issues

### 4. Network Analytics Dashboard
- Pressure trend charts
- Flow rate monitoring
- Fault occurrence histograms
- Pipeline status distribution
- Network health percentage
- Key performance indicators

### 5. Demo Mode
- Fully functional demonstration with realistic campus topology
- Pre-configured fault scenario (East Wing Riser A rupture)
- Automated simulation workflow
- Perfect for presentations and testing

## 🛠️ Technology Stack

- **Frontend Framework:** React 18 with TypeScript
- **Build Tool:** Vite
- **UI Styling:** Tailwind CSS
- **Network Visualization:** React Flow (interactive node-edge graphs)
- **Charts:** Recharts
- **Icons:** Lucide React
- **Routing:** React Router v6
- **API Communication:** Axios
- **WebSocket:** Socket.IO Client (ready for real-time updates)
- **State Management:** React Hooks (useState, useEffect, custom hooks)

## 📦 Installation & Setup

### Prerequisites
- Node.js 18+ and npm (or yarn/pnpm)
- Modern web browser (Chrome, Firefox, Edge, Safari)

### Steps

1. **Clone or navigate to project directory:**
```bash
cd "c:\Users\payal\OneDrive\Desktop\water fault statement"
```

2. **Install dependencies:**
```bash
npm install
```

3. **Configure environment (optional):**
The project comes with a `.env` file pre-configured for demo mode. To connect to a real backend:
```env
VITE_API_BASE_URL=http://localhost:5000
VITE_WS_URL=ws://localhost:5000
VITE_DEMO_MODE=false
```

4. **Start development server:**
```bash
npm run dev
```

5. **Open in browser:**
Navigate to `http://localhost:3000`

## 🚀 Usage Guide

### Running the Demo Scenario

1. Click **"Run Demo Scenario"** button on the Network Map page
2. The system automatically selects Valve V-04 (East Wing)
3. A fault scenario is loaded showing:
   - Suspected branch rupture in Riser A
   - Pressure drop affecting Chemistry and Physics Labs
   - Multiple washroom overflow reports
4. The simulation panel shows:
   - 5 isolated pipelines
   - 4 affected buildings (2 critical)
   - Warnings about laboratory water supply loss
5. The network map updates to show isolated (grey) and critical (red) components
6. Click **"Reset Demo"** to restore the network to normal state

### Manual Valve Simulation

1. Navigate to **Network Map** page
2. Click any valve node (marked with ⚙️ icon)
3. The simulation panel opens on the right
4. Review valve information
5. Click **"SIMULATE VALVE ISOLATION"**
6. Review impact analysis:
   - Isolated pipeline count
   - Affected buildings list
   - Critical facility warnings
7. Click **"Reset Simulation"** to clear results
8. Try different valves to see varied impacts

### Exploring the Dashboard

- **Dashboard:** Overview statistics, network health, recent alerts
- **Network Map:** Interactive topology, valve simulation
- **Fault Alerts:** Filter and search all faults, view details
- **Analytics:** Charts showing pressure, flow, and fault trends

## 📁 Project Structure

```
src/
├── components/
│   ├── common/           # Reusable UI components
│   │   ├── Badge.tsx
│   │   ├── Button.tsx
│   │   ├── Card.tsx
│   │   └── LoadingSpinner.tsx
│   ├── layout/           # Layout components
│   │   ├── MainLayout.tsx
│   │   ├── Sidebar.tsx
│   │   └── TopNav.tsx
│   ├── dashboard/        # Dashboard-specific components
│   │   └── StatCard.tsx
│   ├── topology/         # Network map components
│   │   ├── NetworkMap.tsx
│   │   ├── CustomNode.tsx
│   │   ├── CustomEdge.tsx
│   │   └── MapLegend.tsx
│   ├── simulation/       # Valve simulation components
│   │   └── ValveSimulationPanel.tsx
│   └── alerts/           # Fault alert components
│       └── FaultAlertCard.tsx
├── pages/                # Main application pages
│   ├── Dashboard.tsx
│   ├── NetworkMapPage.tsx
│   ├── FaultManagement.tsx
│   └── Analytics.tsx
├── services/             # API and data services
│   ├── api.ts           # REST API service
│   ├── socket.ts        # WebSocket service
│   └── mockData.ts      # Demo data
├── hooks/                # Custom React hooks
│   ├── useNetworkData.ts
│   └── useFaultAlerts.ts
├── types/                # TypeScript type definitions
│   ├── network.ts
│   ├── fault.ts
│   └── dashboard.ts
├── utils/                # Utility functions
│   └── networkHelpers.ts
├── App.tsx               # Main app component
├── main.tsx              # App entry point
└── index.css             # Global styles
```

## 🔗 Backend Integration

The frontend is designed to integrate with a backend providing:

### Expected API Endpoints
```
GET  /api/campuses              - List all campuses
GET  /api/network/topology      - Network topology (nodes + edges)
GET  /api/dashboard/stats       - Dashboard statistics
GET  /api/faults                - Fault alerts
GET  /api/reservoirs            - Reservoir data
GET  /api/valves                - Valve data
POST /api/simulate/isolation    - Valve isolation simulation
```

### WebSocket Events
```
network:update    - Network topology changed
fault:detected    - New fault detected
pressure:update   - Pressure reading updated
valve:update      - Valve status changed
simulation:update - Simulation result available
```

### Mock Data Fallback
If the backend is unavailable, the application automatically falls back to comprehensive mock data, ensuring the dashboard remains fully functional for demos and development.

## 🎨 Design Philosophy

- **Industrial Operations Aesthetic:** Dark navy sidebar, clean white workspace, professional color palette
- **Status-Driven Colors:** Green (healthy), Red (faulty), Orange (warning), Grey (isolated)
- **Critical Facility Protection:** Visual indicators (⚠️) for labs and academic buildings
- **Information Hierarchy:** Most important data (faults, critical warnings) is prominently displayed
- **Progressive Disclosure:** Detailed information revealed on click, overview visible at glance
- **Responsive Design:** Works on desktop, laptop, tablet, and mobile

## 🧪 Testing the Application

### Verify Installation
```bash
npm run build
```
Should complete without TypeScript errors.

### Test Features Checklist
- [ ] Dashboard loads with statistics
- [ ] Network map displays with nodes and edges
- [ ] Can zoom and pan the network map
- [ ] Clicking a valve opens simulation panel
- [ ] Demo scenario button works
- [ ] Simulation shows warnings for critical facilities
- [ ] Fault alerts page displays and filters work
- [ ] Analytics charts render correctly
- [ ] Demo mode indicator shows in header
- [ ] Campus selector changes campus

## 🚨 Important Notes

### Safety & Compliance

1. **This is a monitoring and simulation tool** - it does NOT control physical valves
2. All simulation results are **PREVIEWS** and require manual verification
3. **Critical facility warnings** must be reviewed by qualified personnel
4. Coordinate with campus maintenance teams before isolation procedures
5. The demo mode is for **testing and presentation only**

### Performance Considerations

- Network maps with 100+ nodes may experience rendering lag
- WebSocket reconnection is automatic (5 attempts with 1s delay)
- Large fault history may require pagination (not yet implemented)

## 📝 Future Enhancements

- [ ] User authentication and role-based access
- [ ] Real-time sensor integration with IoT devices
- [ ] Mobile app for field maintenance teams
- [ ] Predictive maintenance using ML models
- [ ] Automated fault root-cause analysis
- [ ] Integration with campus BMS/SCADA systems
- [ ] Historical playback of fault scenarios
- [ ] Maintenance work order integration
- [ ] Multi-language support
- [ ] Export reports to PDF

## 👥 Credits

**Member 3 - Interactive Map & Operations UI**

Developed as part of a smart campus water management system project. This frontend dashboard integrates with:
- Member 1: IoT sensor network and data collection
- Member 2: Backend API, graph algorithms, and fault detection engine

## 📄 License

This project is provided for educational and demonstration purposes.

## 🆘 Support

For issues or questions:
1. Check the browser console for error messages
2. Verify `.env` configuration
3. Ensure all dependencies are installed (`npm install`)
4. Try clearing browser cache and restarting dev server

---

**Built with ❤️ for safer, smarter campus water management**
