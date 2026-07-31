use std::{cell::RefCell, collections::HashMap};

use openmls::{
    credentials::{BasicCredential, CredentialWithKey},
    framing::{
        MlsMessageBodyIn, MlsMessageIn, ProcessedMessageContent, ProtocolMessage,
    },
    group::{GroupId, MlsGroup, MlsGroupJoinConfig, StagedWelcome},
    key_packages::{KeyPackage, KeyPackageIn},
    versions::ProtocolVersion,
};
use openmls_basic_credential::SignatureKeyPair;
use openmls_rust_crypto::OpenMlsRustCrypto;
use openmls_traits::{
    random::OpenMlsRand,
    types::{Ciphersuite, SignatureScheme},
    OpenMlsProvider,
};
use tls_codec::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

const MLS_PROTOCOL_VERSION: u16 = 1;
const MLS_CIPHER_SUITE_ID: u16 = 0x0001;
const PERSISTENCE_CAPABILITY: &str = "ephemeral";
const CIPHERSUITE: Ciphersuite =
    Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519;

struct DeviceCredentialState {
    provider: OpenMlsRustCrypto,
    signer: SignatureKeyPair,
    credential_with_key: CredentialWithKey,
}

struct GroupState {
    identity_handle: String,
    group: MlsGroup,
}

#[derive(Default)]
struct AdapterState {
    identities: HashMap<String, DeviceCredentialState>,
    groups: HashMap<String, GroupState>,
}

thread_local! {
    static STATE: RefCell<AdapterState> = RefCell::new(AdapterState::default());
}

fn js_error(code: &str, error: impl core::fmt::Display) -> JsError {
    JsError::new(&format!("{code}: {error}"))
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    let mut output = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        use core::fmt::Write;
        let _ = write!(output, "{byte:02x}");
    }
    output
}

fn assert_ephemeral(persistence: &str) -> Result<(), JsError> {
    match persistence {
        "ephemeral" => Ok(()),
        "durable" => Err(JsError::new(
            "MLS_DURABLE_PERSISTENCE_UNAVAILABLE: Phase 14.3 remains ephemeral",
        )),
        _ => Err(JsError::new(
            "MLS_PERSISTENCE_MODE_INVALID: expected ephemeral or durable",
        )),
    }
}

fn secure_random(provider: &OpenMlsRustCrypto, length: usize) -> Result<Vec<u8>, JsError> {
    provider
        .rand()
        .random_vec(length)
        .map_err(|error| js_error("MLS_SECURE_RANDOM_UNAVAILABLE", error))
}

fn epoch(group: &MlsGroup) -> u64 {
    group.epoch().as_u64()
}

fn serialize_message(message: &impl Serialize, code: &str) -> Result<Vec<u8>, JsError> {
    message
        .tls_serialize_detached()
        .map_err(|error| js_error(code, error))
}

#[wasm_bindgen]
pub struct DeviceCredentialOutput {
    handle: String,
    credential_bytes: Vec<u8>,
    signature_public_key: Vec<u8>,
    key_package_bytes: Vec<u8>,
    key_package_reference: String,
}

#[wasm_bindgen]
impl DeviceCredentialOutput {
    #[wasm_bindgen(getter)]
    pub fn handle(&self) -> String {
        self.handle.clone()
    }
    #[wasm_bindgen(getter, js_name = protocolVersion)]
    pub fn protocol_version(&self) -> u16 {
        MLS_PROTOCOL_VERSION
    }
    #[wasm_bindgen(getter, js_name = cipherSuiteId)]
    pub fn cipher_suite_id(&self) -> u16 {
        MLS_CIPHER_SUITE_ID
    }
    #[wasm_bindgen(getter, js_name = credentialBytes)]
    pub fn credential_bytes(&self) -> Vec<u8> {
        self.credential_bytes.clone()
    }
    #[wasm_bindgen(getter, js_name = signaturePublicKey)]
    pub fn signature_public_key(&self) -> Vec<u8> {
        self.signature_public_key.clone()
    }
    #[wasm_bindgen(getter, js_name = keyPackageBytes)]
    pub fn key_package_bytes(&self) -> Vec<u8> {
        self.key_package_bytes.clone()
    }
    #[wasm_bindgen(getter, js_name = keyPackageReference)]
    pub fn key_package_reference(&self) -> String {
        self.key_package_reference.clone()
    }
    #[wasm_bindgen(getter, js_name = persistenceCapability)]
    pub fn persistence_capability(&self) -> String {
        PERSISTENCE_CAPABILITY.to_owned()
    }
}

#[wasm_bindgen]
pub struct GroupOutput {
    handle: String,
    group_id: String,
    epoch: u64,
}

#[wasm_bindgen]
impl GroupOutput {
    #[wasm_bindgen(getter)]
    pub fn handle(&self) -> String {
        self.handle.clone()
    }
    #[wasm_bindgen(getter, js_name = groupId)]
    pub fn group_id(&self) -> String {
        self.group_id.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn epoch(&self) -> u64 {
        self.epoch
    }
    #[wasm_bindgen(getter, js_name = cipherSuiteId)]
    pub fn cipher_suite_id(&self) -> u16 {
        MLS_CIPHER_SUITE_ID
    }
}

#[wasm_bindgen]
pub struct AddMemberOutput {
    commit: Vec<u8>,
    welcome: Vec<u8>,
    epoch: u64,
}

#[wasm_bindgen]
impl AddMemberOutput {
    #[wasm_bindgen(getter)]
    pub fn commit(&self) -> Vec<u8> {
        self.commit.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn welcome(&self) -> Vec<u8> {
        self.welcome.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn epoch(&self) -> u64 {
        self.epoch
    }
}

#[wasm_bindgen]
pub struct UnprotectedMessageOutput {
    plaintext: Vec<u8>,
    authenticated_data: Vec<u8>,
    epoch: u64,
}

#[wasm_bindgen]
impl UnprotectedMessageOutput {
    #[wasm_bindgen(getter)]
    pub fn plaintext(&self) -> Vec<u8> {
        self.plaintext.clone()
    }
    #[wasm_bindgen(getter, js_name = authenticatedData)]
    pub fn authenticated_data(&self) -> Vec<u8> {
        self.authenticated_data.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn epoch(&self) -> u64 {
        self.epoch
    }
}

#[wasm_bindgen]
pub fn initialize_openmls() -> Result<(), JsError> {
    let provider = OpenMlsRustCrypto::default();
    let _ = secure_random(&provider, 32)?;
    Ok(())
}

#[wasm_bindgen]
pub fn persistence_capability() -> String {
    PERSISTENCE_CAPABILITY.to_owned()
}

#[wasm_bindgen]
pub fn assert_persistence_mode(persistence: &str) -> Result<(), JsError> {
    assert_ephemeral(persistence)
}

#[wasm_bindgen]
pub fn create_device_credential(
    identity: &str,
    persistence: &str,
) -> Result<DeviceCredentialOutput, JsError> {
    assert_ephemeral(persistence)?;
    if identity.is_empty() || identity.len() > 512 {
        return Err(JsError::new(
            "MLS_CREDENTIAL_IDENTITY_INVALID: expected 1-512 UTF-8 bytes",
        ));
    }

    let provider = OpenMlsRustCrypto::default();
    let signer = SignatureKeyPair::new(SignatureScheme::ED25519)
        .map_err(|error| js_error("MLS_SIGNATURE_KEY_GENERATION_FAILED", error))?;
    signer
        .store(provider.storage())
        .map_err(|error| js_error("MLS_SIGNATURE_KEY_STORAGE_FAILED", error))?;
    let credential_with_key = CredentialWithKey {
        credential: BasicCredential::new(identity.as_bytes().to_vec()).into(),
        signature_key: signer.public().into(),
    };
    let credential_bytes = serialize_message(
        &credential_with_key.credential,
        "MLS_CREDENTIAL_SERIALIZATION_FAILED",
    )?;
    let signature_public_key = credential_with_key.signature_key.as_slice().to_vec();
    let key_package_bundle = KeyPackage::builder()
        .build(
            CIPHERSUITE,
            &provider,
            &signer,
            credential_with_key.clone(),
        )
        .map_err(|error| js_error("MLS_KEY_PACKAGE_GENERATION_FAILED", error))?;
    let key_package = key_package_bundle.key_package();
    let key_package_bytes =
        serialize_message(key_package, "MLS_KEY_PACKAGE_SERIALIZATION_FAILED")?;
    let key_package_reference = key_package
        .hash_ref(provider.crypto())
        .map_err(|error| js_error("MLS_KEY_PACKAGE_REFERENCE_FAILED", error))?;
    let handle = format!("mlscred_{}", bytes_to_hex(&secure_random(&provider, 16)?));

    let replaced = STATE.with(|state| {
        state.borrow_mut().identities.insert(
            handle.clone(),
            DeviceCredentialState {
                provider,
                signer,
                credential_with_key,
            },
        )
    });
    if replaced.is_some() {
        return Err(JsError::new("MLS_HANDLE_COLLISION"));
    }
    Ok(DeviceCredentialOutput {
        handle,
        credential_bytes,
        signature_public_key,
        key_package_bytes,
        key_package_reference: format!("mlskp_{}", bytes_to_hex(key_package_reference.as_slice())),
    })
}

#[wasm_bindgen]
pub fn create_group(identity_handle: &str) -> Result<GroupOutput, JsError> {
    STATE.with(|state| {
        let mut state = state.borrow_mut();
        let identity = state
            .identities
            .get(identity_handle)
            .ok_or_else(|| JsError::new("MLS_IDENTITY_HANDLE_INVALID"))?;
        let group_id_bytes = secure_random(&identity.provider, 16)?;
        let group = MlsGroup::builder()
            .ciphersuite(CIPHERSUITE)
            .use_ratchet_tree_extension(true)
            .with_group_id(GroupId::from_slice(&group_id_bytes))
            .build(
                &identity.provider,
                &identity.signer,
                identity.credential_with_key.clone(),
            )
            .map_err(|error| js_error("MLS_GROUP_CREATE_FAILED", error))?;
        let handle = format!(
            "mlsgroup_{}",
            bytes_to_hex(&secure_random(&identity.provider, 16)?)
        );
        let output = GroupOutput {
            handle: handle.clone(),
            group_id: format!("mlsgroupid_{}", bytes_to_hex(&group_id_bytes)),
            epoch: epoch(&group),
        };
        if state
            .groups
            .insert(
                handle,
                GroupState {
                    identity_handle: identity_handle.to_owned(),
                    group,
                },
            )
            .is_some()
        {
            return Err(JsError::new("MLS_GROUP_HANDLE_COLLISION"));
        }
        Ok(output)
    })
}

#[wasm_bindgen]
pub fn add_member(group_handle: &str, key_package_bytes: &[u8]) -> Result<AddMemberOutput, JsError> {
    STATE.with(|state| {
        let mut state = state.borrow_mut();
        let mut group_state = state
            .groups
            .remove(group_handle)
            .ok_or_else(|| JsError::new("MLS_GROUP_HANDLE_INVALID"))?;
        let result = (|| {
            let identity = state
                .identities
                .get(&group_state.identity_handle)
                .ok_or_else(|| JsError::new("MLS_IDENTITY_HANDLE_INVALID"))?;
            let key_package = KeyPackageIn::tls_deserialize(&mut key_package_bytes.as_ref())
                .map_err(|error| js_error("MLS_KEY_PACKAGE_INVALID", error))?
                .validate(identity.provider.crypto(), ProtocolVersion::Mls10)
                .map_err(|error| js_error("MLS_KEY_PACKAGE_INVALID", error))?;
            let (commit, welcome, _) = group_state
                .group
                .add_members(&identity.provider, &identity.signer, &[key_package])
                .map_err(|error| js_error("MLS_ADD_MEMBER_FAILED", error))?;
            let commit = serialize_message(&commit, "MLS_COMMIT_SERIALIZATION_FAILED")?;
            let welcome = serialize_message(&welcome, "MLS_WELCOME_SERIALIZATION_FAILED")?;
            group_state
                .group
                .merge_pending_commit(&identity.provider)
                .map_err(|error| js_error("MLS_COMMIT_MERGE_FAILED", error))?;
            Ok(AddMemberOutput {
                commit,
                welcome,
                epoch: epoch(&group_state.group),
            })
        })();
        state.groups.insert(group_handle.to_owned(), group_state);
        result
    })
}

#[wasm_bindgen]
pub fn process_commit(group_handle: &str, commit_bytes: &[u8]) -> Result<u64, JsError> {
    STATE.with(|state| {
        let mut state = state.borrow_mut();
        let mut group_state = state
            .groups
            .remove(group_handle)
            .ok_or_else(|| JsError::new("MLS_GROUP_HANDLE_INVALID"))?;
        let result = (|| {
            let identity = state
                .identities
                .get(&group_state.identity_handle)
                .ok_or_else(|| JsError::new("MLS_IDENTITY_HANDLE_INVALID"))?;
            let message = MlsMessageIn::tls_deserialize(&mut commit_bytes.as_ref())
                .map_err(|error| js_error("MLS_COMMIT_INVALID", error))?;
            let protocol_message: ProtocolMessage = match message.extract() {
                MlsMessageBodyIn::PublicMessage(message) => message.into(),
                MlsMessageBodyIn::PrivateMessage(message) => message.into(),
                _ => return Err(JsError::new("MLS_COMMIT_MESSAGE_TYPE_INVALID")),
            };
            let expected = epoch(&group_state.group);
            if protocol_message.epoch().as_u64() != expected {
                return Err(JsError::new("MLS_EPOCH_MISMATCH"));
            }
            let processed = group_state
                .group
                .process_message(&identity.provider, protocol_message)
                .map_err(|error| js_error("MLS_COMMIT_PROCESS_FAILED", error))?;
            match processed.into_content() {
                ProcessedMessageContent::StagedCommitMessage(staged) => group_state
                    .group
                    .merge_staged_commit(&identity.provider, *staged)
                    .map_err(|error| js_error("MLS_COMMIT_MERGE_FAILED", error))?,
                _ => return Err(JsError::new("MLS_COMMIT_MESSAGE_TYPE_INVALID")),
            }
            Ok(epoch(&group_state.group))
        })();
        state.groups.insert(group_handle.to_owned(), group_state);
        result
    })
}

#[wasm_bindgen]
pub fn join_group(identity_handle: &str, welcome_bytes: &[u8]) -> Result<GroupOutput, JsError> {
    STATE.with(|state| {
        let mut state = state.borrow_mut();
        let identity = state
            .identities
            .get(identity_handle)
            .ok_or_else(|| JsError::new("MLS_IDENTITY_HANDLE_INVALID"))?;
        let message = MlsMessageIn::tls_deserialize(&mut welcome_bytes.as_ref())
            .map_err(|error| js_error("MLS_WELCOME_INVALID", error))?;
        let welcome = match message.extract() {
            MlsMessageBodyIn::Welcome(welcome) => welcome,
            _ => return Err(JsError::new("MLS_WELCOME_MESSAGE_TYPE_INVALID")),
        };
        let config = MlsGroupJoinConfig::builder()
            .use_ratchet_tree_extension(true)
            .build();
        let group = StagedWelcome::new_from_welcome(&identity.provider, &config, welcome, None)
            .map_err(|error| js_error("MLS_WELCOME_JOIN_FAILED", error))?
            .into_group(&identity.provider)
            .map_err(|error| js_error("MLS_WELCOME_JOIN_FAILED", error))?;
        let group_id = format!("mlsgroupid_{}", bytes_to_hex(group.group_id().as_slice()));
        let handle = format!(
            "mlsgroup_{}",
            bytes_to_hex(&secure_random(&identity.provider, 16)?)
        );
        let output = GroupOutput {
            handle: handle.clone(),
            group_id,
            epoch: epoch(&group),
        };
        if state
            .groups
            .insert(
                handle,
                GroupState {
                    identity_handle: identity_handle.to_owned(),
                    group,
                },
            )
            .is_some()
        {
            return Err(JsError::new("MLS_GROUP_HANDLE_COLLISION"));
        }
        Ok(output)
    })
}

#[wasm_bindgen]
pub fn current_epoch(group_handle: &str) -> Result<u64, JsError> {
    STATE.with(|state| {
        state
            .borrow()
            .groups
            .get(group_handle)
            .map(|group| epoch(&group.group))
            .ok_or_else(|| JsError::new("MLS_GROUP_HANDLE_INVALID"))
    })
}

#[wasm_bindgen]
pub fn protect_application_message(
    group_handle: &str,
    plaintext: &[u8],
    authenticated_data: &[u8],
) -> Result<Vec<u8>, JsError> {
    if plaintext.is_empty() {
        return Err(JsError::new("MLS_PLAINTEXT_INVALID"));
    }
    STATE.with(|state| {
        let mut state = state.borrow_mut();
        let mut group_state = state
            .groups
            .remove(group_handle)
            .ok_or_else(|| JsError::new("MLS_GROUP_HANDLE_INVALID"))?;
        let result = (|| {
            let identity = state
                .identities
                .get(&group_state.identity_handle)
                .ok_or_else(|| JsError::new("MLS_IDENTITY_HANDLE_INVALID"))?;
            group_state.group.set_aad(authenticated_data.to_vec());
            let message = group_state
                .group
                .create_message(&identity.provider, &identity.signer, plaintext)
                .map_err(|error| js_error("MLS_PROTECT_FAILED", error))?;
            serialize_message(&message, "MLS_PRIVATE_MESSAGE_SERIALIZATION_FAILED")
        })();
        state.groups.insert(group_handle.to_owned(), group_state);
        result
    })
}

#[wasm_bindgen]
pub fn unprotect_application_message(
    group_handle: &str,
    private_message_bytes: &[u8],
) -> Result<UnprotectedMessageOutput, JsError> {
    STATE.with(|state| {
        let mut state = state.borrow_mut();
        let mut group_state = state
            .groups
            .remove(group_handle)
            .ok_or_else(|| JsError::new("MLS_GROUP_HANDLE_INVALID"))?;
        let result = (|| {
            let identity = state
                .identities
                .get(&group_state.identity_handle)
                .ok_or_else(|| JsError::new("MLS_IDENTITY_HANDLE_INVALID"))?;
            let message = MlsMessageIn::tls_deserialize(&mut private_message_bytes.as_ref())
                .map_err(|error| js_error("MLS_PRIVATE_MESSAGE_INVALID", error))?;
            let protocol_message: ProtocolMessage = match message.extract() {
                MlsMessageBodyIn::PrivateMessage(message) => message.into(),
                _ => return Err(JsError::new("MLS_PRIVATE_MESSAGE_TYPE_INVALID")),
            };
            let message_epoch = protocol_message.epoch().as_u64();
            if message_epoch != epoch(&group_state.group) {
                return Err(JsError::new("MLS_EPOCH_MISMATCH"));
            }
            let processed = group_state
                .group
                .process_message(&identity.provider, protocol_message)
                .map_err(|error| js_error("MLS_UNPROTECT_FAILED", error))?;
            let authenticated_data = processed.aad().to_vec();
            match processed.into_content() {
                ProcessedMessageContent::ApplicationMessage(application) => {
                    Ok(UnprotectedMessageOutput {
                        plaintext: application.into_bytes(),
                        authenticated_data,
                        epoch: message_epoch,
                    })
                }
                _ => Err(JsError::new("MLS_APPLICATION_MESSAGE_TYPE_INVALID")),
            }
        })();
        state.groups.insert(group_handle.to_owned(), group_state);
        result
    })
}

#[wasm_bindgen]
pub fn has_handle(handle: &str) -> bool {
    STATE.with(|state| state.borrow().identities.contains_key(handle))
}

#[wasm_bindgen]
pub fn dispose(handle: &str) -> bool {
    STATE.with(|state| {
        let mut state = state.borrow_mut();
        let removed = state.identities.remove(handle).is_some();
        if removed {
            state
                .groups
                .retain(|_, group| group.identity_handle != handle);
        }
        removed
    })
}

#[wasm_bindgen]
pub fn dispose_group(group_handle: &str) -> bool {
    STATE.with(|state| state.borrow_mut().groups.remove(group_handle).is_some())
}
