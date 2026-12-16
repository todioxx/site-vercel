import { runtimeScene, validSceneId } from '../../frontend/clube/engine/published-scene.js';

export function sceneDecision(current, requested) {
  if(!validSceneId(current)||!validSceneId(requested))return 'reject';
  if(current===requested)return 'reuse';
  return BigInt(requested)>BigInt(current)?'load':'reject';
}

export async function loadSignedScene(env, claims, pass, fetchFn=fetch) {
  if(!env.WORLD_SCENARIO_API_URL || !pass)throw Error('Scenario endpoint or pass missing');
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),8000);
  try {
  const response=await fetchFn(env.WORLD_SCENARIO_API_URL,{
    headers:{Authorization:'Bearer '+pass},redirect:'error',signal:controller.signal
  });
  if(!response.ok)throw Error('Scenario endpoint HTTP '+response.status);
  const {active,channel}=await response.json();
  if(channel!==claims.channel || active?.id!==claims.sceneVersion || !active.scenario)throw Error('Scenario version mismatch');
  return {id:active.id,scene:runtimeScene(active.scenario)};
  } finally {clearTimeout(timer);}
}
