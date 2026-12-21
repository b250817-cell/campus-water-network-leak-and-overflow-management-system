"""Scenario data for the Mainline B Rupture simulation.

Plain data only. The simulator service reads these values to create the
reports and the incident. Report types match schemas.ReportType values.
"""

INCIDENT_TITLE = "Mainline B Rupture: Wing B pressure loss"

# Expected outcome of the scenario, used by tests and the simulator result.
ROOT_CAUSE_LABEL = "Branch B Leak"
RECOMMENDED_VALVE = "V3"

# Nine reports: three per building (B1, B2, B3), with two low_pressure and
# one leak each.
SCENARIO_REPORTS = [
    # Block B1
    {
        "building_id": "B1",
        "report_type": "low_pressure",
        "description": "Water pressure has dropped sharply on the ground floor of Block B1.",
        "reporter_name": "Ananya Rao",
    },
    {
        "building_id": "B1",
        "report_type": "low_pressure",
        "description": "Taps on the upper floors of Block B1 are only trickling.",
        "reporter_name": "Rahul Verma",
    },
    {
        "building_id": "B1",
        "report_type": "leak",
        "description": "Water is pooling on the ground outside Block B1.",
        "reporter_name": "Meera Iyer",
    },
    # Block B2
    {
        "building_id": "B2",
        "report_type": "low_pressure",
        "description": "Block B2 washrooms have almost no water pressure.",
        "reporter_name": "Karan Mehta",
    },
    {
        "building_id": "B2",
        "report_type": "low_pressure",
        "description": "The Block B2 lab sinks are running dry.",
        "reporter_name": "Sneha Kulkarni",
    },
    {
        "building_id": "B2",
        "report_type": "leak",
        "description": "A wet patch is spreading along the pipe run beside Block B2.",
        "reporter_name": "Vikram Singh",
    },
    # Hostel B3
    {
        "building_id": "B3",
        "report_type": "low_pressure",
        "description": "Hostel B3 showers have lost pressure on every floor.",
        "reporter_name": "Priya Nair",
    },
    {
        "building_id": "B3",
        "report_type": "low_pressure",
        "description": "The Hostel B3 mess kitchen reports weak water flow.",
        "reporter_name": "Arjun Das",
    },
    {
        "building_id": "B3",
        "report_type": "leak",
        "description": "Water is seeping out of the ground near the Hostel B3 entrance.",
        "reporter_name": "Divya Menon",
    },
]
