import { builtinEnvironments } from 'vitest/runtime';

// Compile Vue templates for mounting with createRenderer in Node, without a DOM dependency.
export default { ...builtinEnvironments.node, name: 'vue-client', viteEnvironment: 'client' };
