// All edit operations: pure functions from a project to a new one. Unchanged items keep their identity, and an
// operation that changes nothing returns the very project it was given.
//
// Operations that create items return { project, select }; `commit` in the store takes both forms.
export { newId, type Ctx, type Edit, type Kind } from './work';
export { assignTracks, normaliseProject } from './normalise';
export * from './place';
export * from './trim';
export * from './speed';
export * from './speed-shapes';
export * from './sound';
export * from './props';
export { lutsOf } from './luts';
export * from './titles';
export * from './project';
export * from './select';
