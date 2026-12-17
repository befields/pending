/**
 * Which edition this build is. `vite build` makes the Red Hat edition (OpenShift wording, `oc`,
 * the official logo on the title); `vite build --mode open` makes the general edition (`kubectl`,
 * kubernetes.io only, no Red Hat marks). The scheduler's own messages are the same in both,
 * because OpenShift runs the Kubernetes scheduler.
 */
export const OPEN_EDITION = import.meta.env?.MODE === 'open';
export const CLI = OPEN_EDITION ? 'kubectl' : 'oc';
export const PLATFORM = OPEN_EDITION ? 'Kubernetes' : 'OpenShift';
