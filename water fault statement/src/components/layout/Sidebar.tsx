import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { 
  LayoutDashboard, 
  Network, 
  AlertTriangle, 
  BarChart3, 
  Droplet,
  Settings
} from 'lucide-react';
import clsx from 'clsx';

interface NavItem {
  name: string;
  path: string;
  icon: React.ReactNode;
}

const navItems: NavItem[] = [
  { name: 'Dashboard', path: '/', icon: <LayoutDashboard size={20} /> },
  { name: 'Network Map', path: '/network', icon: <Network size={20} /> },
  { name: 'Fault Alerts', path: '/faults', icon: <AlertTriangle size={20} /> },
  { name: 'Analytics', path: '/analytics', icon: <BarChart3 size={20} /> },
];

export const Sidebar: React.FC = () => {
  const location = useLocation();

  return (
    <aside className="w-64 bg-navy-900 text-white h-screen fixed left-0 top-0 flex flex-col">
      {/* Logo Section */}
      <div className="p-6 border-b border-navy-700">
        <div className="flex items-center space-x-3">
          <Droplet className="text-teal-400" size={32} />
          <div>
            <h1 className="text-xl font-bold">AquaGuard</h1>
            <p className="text-xs text-gray-400">Water Network Monitor</p>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 py-6">
        <ul className="space-y-2 px-3">
          {navItems.map((item) => {
            const isActive = location.pathname === item.path;
            return (
              <li key={item.path}>
                <Link
                  to={item.path}
                  className={clsx(
                    'flex items-center space-x-3 px-4 py-3 rounded-lg transition-all duration-200',
                    isActive
                      ? 'bg-teal-600 text-white'
                      : 'text-gray-300 hover:bg-navy-800 hover:text-white'
                  )}
                >
                  {item.icon}
                  <span className="font-medium">{item.name}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Footer */}
      <div className="p-6 border-t border-navy-700">
        <Link
          to="/settings"
          className="flex items-center space-x-3 px-4 py-3 rounded-lg text-gray-300 hover:bg-navy-800 hover:text-white transition-all duration-200"
        >
          <Settings size={20} />
          <span className="font-medium">Settings</span>
        </Link>
        <div className="mt-4 px-4 text-xs text-gray-500">
          <p>Version 1.0.0</p>
          <p className="mt-1">© 2024 AquaGuard</p>
        </div>
      </div>
    </aside>
  );
};
