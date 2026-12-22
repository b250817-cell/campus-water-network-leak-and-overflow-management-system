import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { MainLayout } from './components/layout/MainLayout';
import { Dashboard } from './pages/Dashboard';
import { NetworkMapPage } from './pages/NetworkMapPage';
import { FaultManagement } from './pages/FaultManagement';
import { Analytics } from './pages/Analytics';
import { socketService } from './services/socket';

function App() {
  useEffect(() => {
    // Initialize WebSocket connection
    socketService.connect();

    return () => {
      socketService.disconnect();
    };
  }, []);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<MainLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="network" element={<NetworkMapPage />} />
          <Route path="faults" element={<FaultManagement />} />
          <Route path="analytics" element={<Analytics />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
