import React, { useState, useEffect } from 'react';
import { Bell, User, Wifi, WifiOff, AlertCircle } from 'lucide-react';
import { Campus } from '../../types/dashboard';
import { socketService } from '../../services/socket';
import { mockNotifications } from '../../services/mockData';

interface TopNavProps {
  selectedCampus: Campus;
  campuses: Campus[];
  onCampusChange: (campus: Campus) => void;
}

export const TopNav: React.FC<TopNavProps> = ({ selectedCampus, campuses, onCampusChange }) => {
  const [currentTime, setCurrentTime] = useState(new Date());
  const [isConnected, setIsConnected] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true';

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setIsConnected(socketService.getConnectionStatus());
  }, []);

  const unreadCount = mockNotifications.filter((n) => !n.read).length;

  return (
    <header className="bg-white border-b border-gray-200 h-16 fixed top-0 left-64 right-0 z-10">
      <div className="h-full px-6 flex items-center justify-between">
        {/* Left Section */}
        <div className="flex items-center space-x-6">
          <div>
            <h2 className="text-lg font-semibold text-gray-800">Water Network Monitoring</h2>
            <p className="text-xs text-gray-500">Real-time campus water distribution management</p>
          </div>

          {/* Campus Selector */}
          <div className="flex items-center space-x-2">
            <label className="text-sm text-gray-600">Campus:</label>
            <select
              value={selectedCampus.id}
              onChange={(e) => {
                const campus = campuses.find((c) => c.id === e.target.value);
                if (campus) onCampusChange(campus);
              }}
              className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              {campuses.map((campus) => (
                <option key={campus.id} value={campus.id}>
                  {campus.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Right Section */}
        <div className="flex items-center space-x-4">
          {/* Demo Mode Indicator */}
          {isDemoMode && (
            <div className="flex items-center space-x-2 px-3 py-1.5 bg-yellow-100 text-yellow-800 rounded-lg demo-pulse">
              <AlertCircle size={16} />
              <span className="text-sm font-medium">DEMO MODE</span>
            </div>
          )}

          {/* Connection Status */}
          <div className="flex items-center space-x-2">
            {isConnected ? (
              <>
                <Wifi size={18} className="text-green-500" />
                <span className="text-xs text-gray-600">Connected</span>
              </>
            ) : (
              <>
                <WifiOff size={18} className="text-gray-400" />
                <span className="text-xs text-gray-600">Offline</span>
              </>
            )}
          </div>

          {/* Current Time */}
          <div className="text-sm text-gray-600">
            {currentTime.toLocaleTimeString('en-US', { 
              hour: '2-digit', 
              minute: '2-digit',
              hour12: true 
            })}
          </div>

          {/* Notifications */}
          <div className="relative">
            <button
              onClick={() => setShowNotifications(!showNotifications)}
              className="relative p-2 hover:bg-gray-100 rounded-lg transition-colors"
            >
              <Bell size={20} className="text-gray-600" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 h-4 w-4 bg-red-500 text-white text-xs flex items-center justify-center rounded-full">
                  {unreadCount}
                </span>
              )}
            </button>

            {/* Notifications Dropdown */}
            {showNotifications && (
              <div className="absolute right-0 mt-2 w-80 bg-white rounded-lg shadow-lg border border-gray-200 max-h-96 overflow-y-auto">
                <div className="p-4 border-b border-gray-200">
                  <h3 className="font-semibold text-gray-800">Notifications</h3>
                </div>
                <div className="divide-y divide-gray-200">
                  {mockNotifications.slice(0, 5).map((notif) => (
                    <div
                      key={notif.id}
                      className={`p-4 hover:bg-gray-50 cursor-pointer ${
                        !notif.read ? 'bg-blue-50' : ''
                      }`}
                    >
                      <p className="text-sm font-medium text-gray-800">{notif.title}</p>
                      <p className="text-xs text-gray-600 mt-1">{notif.message}</p>
                      <p className="text-xs text-gray-400 mt-1">
                        {new Date(notif.timestamp).toLocaleString()}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* User Profile */}
          <button className="flex items-center space-x-2 p-2 hover:bg-gray-100 rounded-lg transition-colors">
            <div className="w-8 h-8 bg-teal-600 rounded-full flex items-center justify-center">
              <User size={18} className="text-white" />
            </div>
            <span className="text-sm font-medium text-gray-700">Admin</span>
          </button>
        </div>
      </div>
    </header>
  );
};
