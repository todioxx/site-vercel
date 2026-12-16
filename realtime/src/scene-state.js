import { runtimeScene, validSceneId } from '../../frontend/clube/engine/published-scene.js';

export function sceneDecision(current, requested) {
  if(!validSceneId(current)||!validSceneId(requested))return 'reject';
  if(current===requested)return 'reuse';
  return BigInt(requested)>BigInt(current)?'load':'reject';
}

export async function loadSignedScene(env, claims, pass, fetchFn=fetch) {
  const response=await fetchFn(env.WORLD_SCENARIO_API_URL,{
    headers:{Authorization:'Bearer '+pass},redirect:'error',signal:AbortSignal.timeout(8000)
  });
  if(!response.ok)throw Error('Scenario endpoint unavailable');
  const {active,channel}=await response.json();
  if(channel!==claims.channel || active?.id!==claims.sceneVersion || !active.scenario)throw Error('Scenario version mismatch');
  return {id:active.id,scene:runtimeScene(active.scenario)};
}
