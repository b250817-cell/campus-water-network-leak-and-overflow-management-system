import React, { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { NetworkMap } from '../components/topology/NetworkMap';
import { ValveSimulationPanel } from '../components/simulation/ValveSimulationPanel';
import { Card } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import { Campus } from '../types/dashboard';
import { ValveData, SimulationResult, NodeStatus, EdgeStatus } from '../types/network';
import { useNetworkData } from '../hooks/useNetworkData';
import { Play, RotateCcw } from 'lucide-react';

export const NetworkMapPage: React.FC = () => {
  const { selectedCampus } = useOutletContext<{ selectedCampus: Campus }>();
  const { topology, valves, loading, error } = useNetworkData(selectedCampus.id);
  
  const [selectedValve, setSelectedValve] = useState<ValveData | null>(null);
  const [showSimulationPanel, setShowSimulationPanel] = useState(false);
  const [currentSimulation, setCurrentSimulation] = useState<SimulationResult | null>(null);
  const [simulatedChanges, setSimulatedChanges] = useState<{
    nodes: { id: string; status: NodeStatus }[];
    edges: { id: string; status: EdgeStatus }[];
  } | null>(null);
  const [demoScenarioActive, setDemoScenarioActive] = useState(false);

  const handleNodeClick = (nodeId: string) => {
    console.log('Node clicked:', nodeId);
    
    // Check if it's a valve
    const valve = valves.find((v) => v.id === nodeId);
    if (valve) {
      setSelectedValve(valve);
      setShowSimulationPanel(true);
    }
  };

  const handleEdgeClick = (edgeId: string) => {
    console.log('Edge clicked:', edgeId);
  };

  const handleSimulate = (result: SimulationResult) => {
    setCurrentSimulation(result);
    
    // Apply simulation changes to the network visualization
    const nodeChanges: { id: string; status: NodeStatus }[] = result.affectedBuildings.map((buildingId) => ({
      id: buildingId,
      status: result.criticalBuildingsAtRisk.includes(buildingId) ? 'critical' : 'isolated',
    }));

    const edgeChanges: { id: string; status: EdgeStatus }[] = result.isolatedPipelines.map((pipelineId) => {
      // Find edges with this pipeline
      const edge = topology?.edges.find((e) => e.data.pipelineId === pipelineId);
      return edge ? { id: edge.id, status: 'isolated' as EdgeStatus } : null;
    }).filter((e): e is { id: string; status: EdgeStatus } => e !== null);

    setSimulatedChanges({ nodes: nodeChanges, edges: edgeChanges });
  };

  const handleResetSimulation = () => {
    setCurrentSimulation(null);
    setSimulatedChanges(null);
  };

  const handleClosePanel = () => {
    setShowSimulationPanel(false);
    setSelectedValve(null);
    handleResetSimulation();
  };

  // Demo scenario: Simulate a fault detection
  const runDemoScenario = () => {
    setDemoScenarioActive(true);
    
    // Auto-select valve-4 which has a faulty downstream connection
    const demoValve = valves.find((v) => v.id === 'valve-4');
    if (demoValve) {
      setSelectedValve(demoValve);
      setShowSimulationPanel(true);
      
      // Automatically trigger simulation after a short delay
      setTimeout(() => {
        const demoResult: SimulationResult = {
          valveId: 'valve-4',
          isolatedPipelines: ['pipe-010', 'pipe-015', 'pipe-016', 'pipe-017', 'pipe-018'],
          affectedBuildings: ['building-2', 'building-3', 'washroom-1', 'washroom-2'],
          criticalBuildingsAtRisk: ['building-2', 'building-3'],
          warnings: [
            'Chemistry Laboratory will lose water supply - CRITICAL FACILITY',
            'Physics Laboratory will experience reduced pressure',
            'Two washroom facilities will be isolated',
          ],
          estimatedPressureDrops: [
            { nodeId: 'building-2', pressure: 0 },
            { nodeId: 'building-3', pressure: 0 },
          ],
        };
        handleSimulate(demoResult);
      }, 1000);
    }
  };

  const resetDemoScenario = () => {
    setDemoScenarioActive(false);
    handleClosePanel();
  };

  if (loading) {
    return <LoadingSpinner size="lg" text="Loading network topology..." />;
  }

  if (error || !topology) {
    return (
      <Card>
        <div className="text-center py-12">
          <p className="text-red-600 font-semibold">Failed to load network data</p>
          <p className="text-gray-600 mt-2">{error || 'Unknown error occurred'}</p>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Interactive Network Topology Map</h1>
          <p className="text-gray-600 mt-1">
            {selectedCampus.name} - Real-time water distribution visualization
          </p>
        </div>
        <div className="flex items-center space-x-3">
          {demoScenarioActive ? (
            <Button variant="secondary" onClick={resetDemoScenario} icon={<RotateCcw size={18} />}>
              Reset Demo
            </Button>
          ) : (
            <Button variant="primary" onClick={runDemoScenario} icon={<Play size={18} />}>
              Run Demo Scenario
            </Button>
          )}
        </div>
      </div>

      {/* Instructions */}
      {!showSimulationPanel && (
        <Card>
          <div className="flex items-start space-x-3">
            <div className="p-2 bg-teal-100 rounded-lg">
              <Play size={20} className="text-teal-600" />
            </div>
            <div>
              <h3 className="font-semibold text-gray-800">How to Use</h3>
              <ul className="text-sm text-gray-600 mt-2 space-y-1">
                <li>• <strong>Click on a valve</strong> to open the isolation simulation panel</li>
                <li>• <strong>Zoom and pan</strong> to explore the network topology</li>
                <li>• <strong>Filter components</strong> by status using the dropdown menu</li>
                <li>• <strong>Run the demo scenario</strong> to see a realistic fault situation</li>
              </ul>
            </div>
          </div>
        </Card>
      )}

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Network Map */}
        <div className={`${showSimulationPanel ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
          <div className="h-[700px]">
            <NetworkMap
              topology={topology}
              onNodeClick={handleNodeClick}
              onEdgeClick={handleEdgeClick}
              simulatedChanges={simulatedChanges || undefined}
            />
          </div>
        </div>

        {/* Simulation Panel */}
        {showSimulationPanel && (
          <div className="lg:col-span-1">
            <div className="h-[700px]">
              <ValveSimulationPanel
                selectedValve={selectedValve}
                campusId={selectedCampus.id}
                onSimulate={handleSimulate}
                onClose={handleClosePanel}
                onReset={handleResetSimulation}
                currentSimulation={currentSimulation}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
