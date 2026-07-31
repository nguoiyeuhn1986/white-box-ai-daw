import { DeviceKeyState } from "../deviceTrust";
import type {
  DeviceKeyPackageAttestation,
  DeviceKeyPackageAttestationValidation,
} from "./keyPackageAttestation";

export type MlsMemberBinding = Readonly<{
  accountId: string;
  actorId: string;
  deviceKeyId: string;
  projectId: string;
  keyPackageReference: string;
  deviceState: DeviceKeyState;
}>;

export type MembershipProposal = Readonly<{
  id: string;
  kind: "add" | "update" | "remove";
  member: MlsMemberBinding;
  authorDeviceKeyId: string;
}>;

export class GroupMembershipController {
  readonly #projectId: string;
  readonly #groupId: string;
  readonly #members = new Map<string, MlsMemberBinding>();
  readonly #pending = new Map<string, MembershipProposal>();
  #epoch: number;

  constructor(input: { projectId: string; groupId: string; epoch?: number }) {
    this.#projectId = input.projectId;
    this.#groupId = input.groupId;
    this.#epoch = input.epoch ?? 0;
  }

  get epoch(): number {
    return this.#epoch;
  }

  members(): readonly MlsMemberBinding[] {
    return Object.freeze([...this.#members.values()]);
  }

  async proposeAdd(input: {
    member: MlsMemberBinding;
    authorDeviceKeyId: string;
    attestation: DeviceKeyPackageAttestation;
    validate: () => Promise<DeviceKeyPackageAttestationValidation>;
  }): Promise<MembershipProposal> {
    this.#assertAuthor(input.authorDeviceKeyId);
    this.#assertBinding(input.member);
    if (input.member.deviceState !== DeviceKeyState.ACTIVE) {
      throw new Error("MLS_MEMBER_DEVICE_NOT_ACTIVE");
    }
    const validation = await input.validate();
    if (!validation.valid) {
      throw new Error(`MLS_KEY_PACKAGE_ATTESTATION_INVALID:${validation.codes.join(",")}`);
    }
    if (
      input.attestation.deviceKeyId !== input.member.deviceKeyId ||
      input.attestation.projectId !== input.member.projectId ||
      input.attestation.keyPackageReference !==
        input.member.keyPackageReference
    ) {
      throw new Error("MLS_KEY_PACKAGE_ATTESTATION_BINDING_MISMATCH");
    }
    return this.#queue("add", input.member, input.authorDeviceKeyId);
  }

  proposeUpdate(input: {
    member: MlsMemberBinding;
    authorDeviceKeyId: string;
  }): MembershipProposal {
    this.#assertAuthor(input.authorDeviceKeyId);
    this.#assertBinding(input.member);
    if (input.member.deviceState !== DeviceKeyState.ACTIVE) {
      throw new Error("MLS_MEMBER_DEVICE_NOT_ACTIVE");
    }
    return this.#queue("update", input.member, input.authorDeviceKeyId);
  }

  proposeRemove(input: {
    member: MlsMemberBinding;
    authorDeviceKeyId: string;
  }): MembershipProposal {
    this.#assertAuthor(input.authorDeviceKeyId);
    this.#assertBinding(input.member);
    return this.#queue("remove", input.member, input.authorDeviceKeyId);
  }

  commit(proposalIds: readonly string[]): number {
    if (proposalIds.length === 0) {
      throw new Error("MLS_COMMIT_WITHOUT_PROPOSALS");
    }
    const proposals = proposalIds.map((id) => {
      const proposal = this.#pending.get(id);
      if (!proposal) {
        throw new Error("MLS_PROPOSAL_UNKNOWN");
      }
      return proposal;
    });
    for (const proposal of proposals) {
      if (proposal.kind === "remove") {
        this.#members.delete(proposal.member.deviceKeyId);
      } else {
        this.#members.set(proposal.member.deviceKeyId, proposal.member);
      }
      this.#pending.delete(proposal.id);
    }
    this.#epoch += 1;
    return this.#epoch;
  }

  removeCompromisedDevices(authorDeviceKeyId: string): readonly MembershipProposal[] {
    return Object.freeze(
      [...this.#members.values()]
        .filter(
          (member) =>
            member.deviceState === DeviceKeyState.REVOKED ||
            member.deviceState === DeviceKeyState.LOST
        )
        .map((member) =>
          this.proposeRemove({ member, authorDeviceKeyId })
        )
    );
  }

  assertCanIssueKeyPackage(state: DeviceKeyState): void {
    if (state !== DeviceKeyState.ACTIVE) {
      throw new Error("MLS_KEY_PACKAGE_ISSUANCE_FORBIDDEN");
    }
  }

  #queue(
    kind: MembershipProposal["kind"],
    member: MlsMemberBinding,
    authorDeviceKeyId: string
  ): MembershipProposal {
    const id = `mlsproposal_${this.#epoch}_${this.#pending.size + 1}`;
    const proposal = Object.freeze({
      id,
      kind,
      member,
      authorDeviceKeyId,
    });
    this.#pending.set(id, proposal);
    return proposal;
  }

  #assertAuthor(authorDeviceKeyId: string): void {
    if (authorDeviceKeyId === "server") {
      throw new Error("MLS_SERVER_MEMBERSHIP_AUTHOR_FORBIDDEN");
    }
  }

  #assertBinding(member: MlsMemberBinding): void {
    if (member.projectId !== this.#projectId || !this.#groupId) {
      throw new Error("MLS_GROUP_PROJECT_BINDING_MISMATCH");
    }
  }
}
