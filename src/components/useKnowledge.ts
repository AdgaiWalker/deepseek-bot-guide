import {usePluginData} from '@docusaurus/useGlobalData';
import type {KnowledgePluginData} from '../knowledge/public';

// Components consume the published snapshot, never the build-time seed.
export function useKnowledge() {
  return usePluginData('diybot-knowledge') as KnowledgePluginData;
}
