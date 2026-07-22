/**
 * Phase 7.5 — Part publication identity helpers.
 */

export type PartPublicationRequestId = string & {
  readonly __brand: "PartPublicationRequestId";
};

export function asPartPublicationRequestId(
  id: string
): PartPublicationRequestId {
  return id as PartPublicationRequestId;
}
