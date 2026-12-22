import React, { useState } from 'react';
import { Card } from '../common/Card';
import { Button } from '../common/Button';
import { AlertCircle, X, Settings, AlertTriangle, Building2, Droplets } from 'lucide-react';
import { ValveData, SimulationResult } from '../../types/network';
import { apiService } from '../../services/api';
import { LoadingSpinner } from '../common/LoadingSpinner';

interface ValveSimulationPanelProps {
  selectedValve: ValveData | null;
  campusId: string;
  onSimulate: (result: SimulationResult) => void;
  onClose: () => void;
  onReset: () => void;
  currentSimulation: SimulationResult | null;
}

export const ValveSimulationPanel: React.FC<ValveSimulationPanelProps> = ({
  selectedValve,
  campusId,
  onSimulate,
  onClose,
  onReset,
  currentSimulation,
}) => {
  const [isSimulating, setIsSimulating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!selectedValve) {
    return (
      <Card className="h-full">
        <div className="flex flex-col items-center justify-center h-full text-center p-8">
          <Settings size={48} className="text-gray-400 mb-4" />
          <h3 className="text-lg font-semibold text-gray-700">No Valve Selected</h3>
          <p className="text-sm text-gray-500 mt-2">
            Click on a valve in the network map to simulate isolation impact
          </p>
        </div>
      </Card>
    );
  }

  const handleSimulate = async () => {
    setIsSimulating(true);
    setError(null);
    try {
      const result = await apiService.simulateValveIsolation(selectedValve.id, campusId);
      onSimulate(result);
    } catch (err) {
      setError('Failed to run simulation. Please try again.');
      console.error('Simulation error:', err);
    } finally {
      setIsSimulating(false);
    }
  };

  return (
    <Card className="h-full overflow-y-auto">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center space-x-3">
          <div className="p-2 bg-teal-100 rounded-lg">
            <Settings size={24} className="text-teal-600" />
          </div>
          <div>
            <h3 className="text-lg font-semibold text-gray-800">Valve Isolation Simulator</h3>
            <p className="text-xs text-gray-500">What-if analysis tool</p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
        >
          <X size={20} className="text-gray-600" />
        </button>
      </div>

      {/* Valve Information */}
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6">
        <h4 className="text-sm font-semibold text-blue-900 mb-3">Selected Valve</h4>
        <div className="space-y-2">
          <div className="flex justify-between">
            <span className="text-xs text-blue-700">Valve ID:</span>
            <span className="text-xs font-medium text-blue-900">{selectedValve.id}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-xs text-blue-700">Name:</span>
            <span className="text-xs font-medium text-blue-900">{selectedValve.name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-xs text-blue-700">Status:</span>
            <span className="text-xs font-medium text-blue-900 uppercase">{selectedValve.status}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-xs text-blue-700">Connected Pipelines:</span>
            <span className="text-xs font-medium text-blue-900">
              {selectedValve.connectedPipelines.length}
            </span>
          </div>
        </div>
      </div>

      {/* Simulation Controls */}
      {!currentSimulation ? (
        <div className="space-y-4">
          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
            <div className="flex items-start space-x-2">
              <AlertTriangle size={18} className="text-yellow-600 mt-0.5" />
              <div>
                <p className="text-xs font-semibold text-yellow-900">Important Notice</p>
                <p className="text-xs text-yellow-700 mt-1">
                  This simulation will show the predicted impact of isolating this valve. 
                  Critical facilities may lose water supply.
                </p>
              </div>
            </div>
          </div>

          <Button
            variant="primary"
            fullWidth
            onClick={handleSimulate}
            loading={isSimulating}
            icon={<AlertCircle size={18} />}
          >
            {isSimulating ? 'Running Simulation...' : 'SIMULATE VALVE ISOLATION'}
          </Button>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3">
              <p className="text-xs text-red-700">{error}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Simulation Results */}
          <div>
            <h4 className="text-sm font-semibold text-gray-800 mb-3">Simulation Results</h4>
            
            {/* Warnings */}
            {currentSimulation.warnings.length > 0 && (
              <div className="bg-red-50 border-2 border-red-300 rounded-lg p-4 mb-4">
                <div className="flex items-start space-x-2 mb-2">
                  <AlertTriangle size={18} className="text-red-600 mt-0.5" />
                  <h5 className="text-sm font-semibold text-red-900">Critical Warnings</h5>
                </div>
                <ul className="space-y-2 ml-6">
                  {currentSimulation.warnings.map((warning, idx) => (
                    <li key={idx} className="text-xs text-red-700">• {warning}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Affected Statistics */}
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-3">
                <div className="flex items-center space-x-2 mb-1">
                  <Droplets size={16} className="text-gray-600" />
                  <span className="text-xs text-gray-600">Isolated Pipelines</span>
                </div>
                <p className="text-xl font-bold text-gray-900">
                  {currentSimulation.isolatedPipelines.length}
                </p>
              </div>
              
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-3">
                <div className="flex items-center space-x-2 mb-1">
                  <Building2 size={16} className="text-gray-600" />
                  <span className="text-xs text-gray-600">Affected Buildings</span>
                </div>
                <p className="text-xl font-bold text-gray-900">
                  {currentSimulation.affectedBuildings.length}
                </p>
              </div>
            </div>

            {/* Critical Buildings */}
            {currentSimulation.criticalBuildingsAtRisk.length > 0 && (
              <div className="bg-orange-50 border border-orange-200 rounded-lg p-4 mb-4">
                <div className="flex items-center space-x-2 mb-2">
                  <AlertTriangle size={16} className="text-orange-600" />
                  <h5 className="text-sm font-semibold text-orange-900">
                    Critical Facilities at Risk ({currentSimulation.criticalBuildingsAtRisk.length})
                  </h5>
                </div>
                <div className="space-y-1">
                  {currentSimulation.criticalBuildingsAtRisk.map((buildingId) => (
                    <div key={buildingId} className="text-xs text-orange-700 ml-6">
                      • {buildingId}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* All Affected Buildings */}
            <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
              <h5 className="text-sm font-semibold text-gray-800 mb-2">All Affected Buildings</h5>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {currentSimulation.affectedBuildings.map((buildingId) => (
                  <div key={buildingId} className="text-xs text-gray-700">
                    • {buildingId}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="space-y-2 pt-4 border-t border-gray-200">
            <Button variant="secondary" fullWidth onClick={onReset}>
              Reset Simulation
            </Button>
            <Button variant="outline" fullWidth onClick={onClose}>
              Close Panel
            </Button>
          </div>

          {/* Disclaimer */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
            <p className="text-xs text-blue-700">
              <strong>Note:</strong> This is a simulation only. No actual valve operations have been performed. 
              Coordinate with maintenance teams before implementing any isolation procedures.
            </p>
          </div>
        </div>
      )}
    </Card>
  );
};
