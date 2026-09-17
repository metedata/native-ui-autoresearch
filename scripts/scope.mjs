import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
/** User intent stays separate from observed evidence. Missing scope preserves legacy projects. */
export function stateWithinScope(config, state) {
  const scope = config.scope;
  return !scope || scope.extent === 'full-app' || (scope.stateIds || []).includes(state.id) || (scope.journeyIds || []).some(id => [state.journeyId, state.transitionId].includes(id)) ||
    (scope.surfaceIds || []).some(id => [state.surfaceId, state.componentId, state.family].includes(id));
}
export function scopedStates(config, { projectRoot = config.__projectRoot } = {}) {
  let inventory = { nodes: [], edges: [] };
  if (config.coverage?.inventory && projectRoot) try { inventory = JSON.parse(readFileSync(resolve(projectRoot, config.coverage.inventory), 'utf8')); } catch { /* Coverage validation reports missing inventory. */ }
  const graphNodes = [...(inventory.nodes || []), ...(config.coverage?.nodes || [])];
  const graphEdges = [...(inventory.edges || []), ...(config.coverage?.edges || [])];
  const states = config.states || [];
  const selected = new Set(states.filter(state => stateWithinScope(config, state)).map(state => state.id));
  // A selected crop still needs its declared parent/context guard, even when it is not an export asset.
  for (let pass = 0; pass < states.length; pass++) {
    const before = selected.size;
    for (const state of states) if (selected.has(state.id)) for (const id of state.guards || []) selected.add(id);
    for (const edge of graphEdges) if (edge.relation === 'parentGuard') {
      const from = graphNodes.find(node => node.id === edge.from)?.stateId || edge.from;
      if (selected.has(from)) selected.add(graphNodes.find(node => node.id === edge.to)?.stateId || edge.to);
    }
    if (selected.size === before) break;
  }
  return states.filter(state => selected.has(state.id));
}
export function scopeIssues(config, { allowMissingStates = false, projectRoot = config.__projectRoot } = {}) {
  const scope = config.scope;
  if (!scope) return [];
  const issues = [];
  if (scope.status !== 'confirmed' || !scope.confirmedBy?.trim()) issues.push('Define the intended use and confirm reconstruction scope with the user before capturing or comparing assets.');
  if (!['video', 'website', 'assets'].includes(scope.purpose)) issues.push('Scope purpose must be video, website or assets.');
  if (!['selected', 'full-app'].includes(scope.extent)) issues.push('Scope extent must be selected or full-app.');
  if (!['still', 'transitions', 'interactive'].includes(scope.motion)) issues.push('Scope motion must be still, transitions or interactive.');
  if (!scope.description?.trim()) issues.push('Describe the deliverable and the surfaces/states it needs.');
  if (scope.extent === 'selected' && !(scope.stateIds?.length || scope.surfaceIds?.length || scope.journeyIds?.length)) issues.push('Selected scope must name at least one state, surface or journey.');
  if (!allowMissingStates) {
    if (scope.extent === 'full-app' && !config.coverage?.inventory && !config.coverage?.nodes?.length) issues.push('Full-app scope requires a source inventory or explicit discovery graph before completeness can be evaluated.');
    if (scope.motion === 'interactive' && !scope.journeyIds?.length) issues.push('Interactive scope must name the required native interaction journeys.');
    if (scope.motion === 'transitions' && !scopedStates(config,{projectRoot}).some(state => state.transitionId)) issues.push('Transition scope requires recorded phase states linked by transitionId.');
    for (const id of scope.stateIds || []) if (!(config.states || []).some(state => state.id === id)) issues.push(`Scoped state ${id} has not been recorded.`);
    for (const id of scope.journeyIds || []) if (!(config.states || []).some(state => state.journeyId === id || state.transitionId === id) && !(config.coverage?.nodes || []).some(node => node.id === id || node.journeyId === id)) issues.push(`Scoped journey ${id} has not been recorded.`);
    for (const id of scope.surfaceIds || []) if (!(config.states || []).some(state => [state.surfaceId, state.componentId, state.family].includes(id))) issues.push(`Scoped surface ${id} has no recorded states.`);
  }
  return issues;
}
export function scopeSummary(config, {projectRoot = config.__projectRoot} = {}) {
  const scope = config.scope;
  const states = scopedStates(config,{projectRoot});
  return { ...(scope || { status: 'legacy', extent: 'declared-states', description: 'Legacy declared state set; no whole-app completeness claim.' }),
    selectedStateIds: states.map(state => state.id),
    supportingStateIds: states.filter(state => !stateWithinScope(config, state)).map(state => state.id),
    deferredStateIds: (config.states || []).filter(state => !states.includes(state)).map(state => state.id),
    issues: scopeIssues(config,{projectRoot}) };
}
export function coverageScope(config, nodes = [], edges = [], unknowns = [], {projectRoot = config.__projectRoot} = {}) {
  const scope = config.scope;
  const states = scopedStates(config,{projectRoot}), stateIds = states.map(state => state.id);
  if (!scope || scope.extent === 'full-app') return { active: !!scope, nodeIds: nodes.map(node => node.id), stateIds, unknownIds: unknowns.map(item => item.id), issues: scopeIssues(config,{projectRoot}) };
  const selected = new Set([...stateIds, ...(scope.motion !== 'still' ? states.map(state => state.transitionId).filter(Boolean) : []), ...(scope.surfaceIds || []), ...(scope.journeyIds || [])]);
  const expandedSurfaces = new Set(scope.surfaceIds || []);
  for (let pass = 0; pass < nodes.length + edges.length; pass++) {
    const before = selected.size + expandedSurfaces.size;
    for (const node of nodes) if (stateIds.includes(node.stateId) || (scope.journeyIds || []).includes(node.journeyId)) selected.add(node.id);
    for (const edge of edges) {
      if (expandedSurfaces.has(edge.from) && ['contains', 'implements'].includes(edge.relation)) { selected.add(edge.to); expandedSurfaces.add(edge.to); }
      if (selected.has(edge.from) && ['dependsOn', 'parentGuard', 'rendersIn', 'implements'].includes(edge.relation)) selected.add(edge.to);
      if (selected.has(edge.to) && ['contains', 'implements'].includes(edge.relation)) selected.add(edge.from);
    }
    if (selected.size + expandedSurfaces.size === before) break;
  }
  const sources = new Set(states.flatMap(state => (state.nativeSource || []).map(anchor => anchor.file)));
  const relevant = item => [item.id, item.stateId, item.surfaceId, item.componentId, item.family, item.journeyId, ...(item.nodeIds || []), ...(item.relatedIds || [])].some(id => selected.has(id)) || (item.source?.file && sources.has(item.source.file));
  return { active: true, nodeIds: nodes.filter(node => selected.has(node.id)).map(node => node.id), stateIds,
    unknownIds: unknowns.filter(relevant).map(item => item.id), issues: scopeIssues(config,{projectRoot}) };
}
