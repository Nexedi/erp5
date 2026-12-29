return [
  context.Base_generateDomain(parent, 'ongoing', 'Ongoing', 'simulation_state', ['confirmed', 'stopped', 'started']),
  context.Base_generateDomain(parent, 'closed', 'Closed', 'simulation_state', ['delivered'])
]
