import rawStreams from '../content/streams.json' with {type: 'json'};
import {validateStreamsRegistry, type StreamIdentity} from './domain/river.ts';

const parsed = validateStreamsRegistry(rawStreams);
if (!parsed.ok) {
  throw new Error(`content/streams.json 非法：${parsed.errors.join('; ')}`);
}

export const registeredStreams: readonly StreamIdentity[] = parsed.registry.streams;
