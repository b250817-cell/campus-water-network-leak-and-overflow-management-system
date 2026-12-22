import React from 'react';
import { Card } from '../common/Card';
import { Badge } from '../common/Badge';
import { FaultAlert } from '../../types/fault';
import { getSeverityBadgeColor, formatTimestamp } from '../../utils/networkHelpers';
import { AlertCircle, MapPin, Building2, Clock } from 'lucide-react';

interface FaultAlertCardProps {
  alert: FaultAlert;
  onClick?: () => void;
}

export const FaultAlertCard: React.FC<FaultAlertCardProps> = ({ alert, onClick }) => {
  const severityColor = getSeverityBadgeColor(alert.severity);

  return (
    <Card hover onClick={onClick} className="cursor-pointer">
      <div className="space-y-3">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-start space-x-3 flex-1">
            <div className={`p-2 rounded-lg ${severityColor}`}>
              <AlertCircle size={20} />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-semibold text-gray-900 mb-1">{alert.title}</h3>
              <p className="text-xs text-gray-600 line-clamp-2">{alert.description}</p>
            </div>
          </div>
          <Badge variant={alert.severity === 'critical' ? 'danger' : alert.severity === 'high' ? 'warning' : 'info'} size="sm">
            {alert.severity.toUpperCase()}
          </Badge>
        </div>

        {/* Details */}
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="flex items-center space-x-2 text-gray-600">
            <MapPin size={14} />
            <span className="truncate">{alert.affectedBranch}</span>
          </div>
          <div className="flex items-center space-x-2 text-gray-600">
            <Clock size={14} />
            <span>{formatTimestamp(alert.detectedAt)}</span>
          </div>
        </div>

        {/* Affected Buildings */}
        {alert.affectedBuildings.length > 0 && (
          <div className="flex items-start space-x-2 text-xs">
            <Building2 size={14} className="text-gray-600 mt-0.5" />
            <div className="flex-1">
              <span className="text-gray-600">Affected: </span>
              <span className="text-gray-900 font-medium">
                {alert.affectedBuildings.slice(0, 2).join(', ')}
                {alert.affectedBuildings.length > 2 && ` +${alert.affectedBuildings.length - 2} more`}
              </span>
            </div>
          </div>
        )}

        {/* Status Badge */}
        <div className="pt-2 border-t border-gray-200">
          <span className={`text-xs font-medium ${
            alert.status === 'active' ? 'text-red-600' :
            alert.status === 'investigating' ? 'text-yellow-600' :
            alert.status === 'resolved' ? 'text-green-600' :
            'text-gray-600'
          }`}>
            Status: {alert.status.charAt(0).toUpperCase() + alert.status.slice(1)}
          </span>
        </div>
      </div>
    </Card>
  );
};
