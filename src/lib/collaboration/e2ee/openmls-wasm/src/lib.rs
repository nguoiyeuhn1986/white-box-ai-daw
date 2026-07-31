use std::{cell::RefCell, collections::HashMap};

mod sealed_storage;

use openmls::{
    credentials::{BasicCredential, CredentialWithKey},
    framing::{MlsMessageBodyIn, MlsMessageIn, ProcessedMessageContent, ProtocolMessage},
    group::{GroupId, MlsGroup, MlsGroupJoinConfig, StagedWelcome},
    key_packages::{KeyPackage, KeyPackageIn},
    prelude::{LeafNodeIndex, LeafNodeParameters},
    versions::ProtocolVersion,
};
use openmls_basic_credential::SignatureKeyPair;
use openmls_rust_crypto::RustCrypto;
use openmls_traits::{
    random::OpenMlsRand,
    storage::CURRENT_VERSION,
    types::{Ciphersuite, SignatureScheme},
    OpenMlsProvider,
};
use sealed_storage::SealedWasmStorageProvider;
use tls_codec::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::JsFuture;
use web_sys::CryptoKey;
use zeroize::Zeroize;

const MLS_PROTOCOL_VERSION: u16 = 1;
const MLS_CIPHER_SUITE_ID: u16 = 0x0001;
const PERSISTENCE_CAPABILITY: &str = "ephemeral";
const VAULT_MAGIC: &str = "WBMLSV1";
const VAULT_SCHEMA_VERSION: u16 = 1;
const VAULT_PLAINTEXT_MAGIC: &[u8; 8] = b"WBMLSPV1";
const CIPHERSUITE: Ciphersuite = Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519;

struct DeviceCredentialState {
    provider: SealedOpenMlsProvider,
    signer: SignatureKeyPair,
    credential_with_key: CredentialWithKey,
    identity: Vec<u8>,
}

#[derive(Debug, Default)]
struct SealedOpenMlsProvider {
    crypto: RustCrypto,
    storage: SealedWasmStorageProvider,
}

impl OpenMlsProvider for SealedOpenMlsProvider {
    type CryptoProvider = RustCrypto;
    type RandProvider = RustCrypto;
    type StorageProvider = SealedWasmStorageProvider;

    fn crypto(&self) -> &Self::CryptoProvider {
        &self.crypto
    }

    fn rand(&self) -> &Self::RandProvider {
        &self.crypto
    }

    fn storage(&self) -> &Self::StorageProvider {
        &self.storage
    }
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

fn hex_to_bytes(value: &str) -> Result<Vec<u8>, JsError> {
    if value.len() % 2 != 0 {
        return Err(JsError::new("MLS_GROUP_ID_INVALID"));
    }
    value
        .as_bytes()
        .chunks_exact(2)
        .map(|pair| {
            let text =
                core::str::from_utf8(pair).map_err(|_| JsError::new("MLS_GROUP_ID_INVALID"))?;
            u8::from_str_radix(text, 16).map_err(|_| JsError::new("MLS_GROUP_ID_INVALID"))
        })
        .collect()
}

fn group_id_bytes(group_id: &str) -> Result<Vec<u8>, JsError> {
    hex_to_bytes(
        group_id
            .strip_prefix("mlsgroupid_")
            .ok_or_else(|| JsError::new("MLS_GROUP_ID_INVALID"))?,
    )
}

fn append_bound_bytes(output: &mut Vec<u8>, value: &[u8]) -> Result<(), JsError> {
    let length =
        u32::try_from(value.len()).map_err(|_| JsError::new("MLS_VAULT_INPUT_TOO_LARGE"))?;
    output.extend_from_slice(&length.to_be_bytes());
    output.extend_from_slice(value);
    Ok(())
}

fn vault_aad(
    account_id: &str,
    device_key_id: &str,
    project_id: &str,
    group_id: &str,
    epoch: u64,
) -> Result<Vec<u8>, JsError> {
    let mut aad = Vec::new();
    aad.extend_from_slice(VAULT_MAGIC.as_bytes());
    aad.extend_from_slice(&VAULT_SCHEMA_VERSION.to_be_bytes());
    aad.extend_from_slice(&CURRENT_VERSION.to_be_bytes());
    for value in [account_id, device_key_id, project_id, group_id] {
        append_bound_bytes(&mut aad, value.as_bytes())?;
    }
    aad.extend_from_slice(&epoch.to_be_bytes());
    Ok(aad)
}

fn crypto() -> Result<web_sys::Crypto, JsError> {
    js_sys::Reflect::get(&js_sys::global(), &JsValue::from_str("crypto"))
        .map_err(|_| JsError::new("MLS_WEBCRYPTO_UNAVAILABLE"))?
        .dyn_into()
        .map_err(|_| JsError::new("MLS_WEBCRYPTO_UNAVAILABLE"))
}

fn validate_wrapping_key(key: &CryptoKey) -> Result<(), JsError> {
    if key.extractable() {
        return Err(JsError::new("MLS_VAULT_KEY_MUST_BE_NON_EXTRACTABLE"));
    }
    let algorithm = key
        .algorithm()
        .map_err(|_| JsError::new("MLS_VAULT_KEY_INVALID"))?;
    let name = js_sys::Reflect::get(&algorithm, &JsValue::from_str("name"))
        .ok()
        .and_then(|value| value.as_string());
    let length = js_sys::Reflect::get(&algorithm, &JsValue::from_str("length"))
        .ok()
        .and_then(|value| value.as_f64());
    if name.as_deref() != Some("AES-GCM") || length != Some(256.0) {
        return Err(JsError::new("MLS_VAULT_KEY_INVALID"));
    }
    Ok(())
}

fn aes_gcm_params(iv: &[u8], aad: &[u8]) -> Result<js_sys::Object, JsError> {
    let params = js_sys::Object::new();
    js_sys::Reflect::set(
        &params,
        &JsValue::from_str("name"),
        &JsValue::from_str("AES-GCM"),
    )
    .map_err(|_| JsError::new("MLS_WEBCRYPTO_PARAMS_FAILED"))?;
    js_sys::Reflect::set(
        &params,
        &JsValue::from_str("iv"),
        &js_sys::Uint8Array::from(iv),
    )
    .map_err(|_| JsError::new("MLS_WEBCRYPTO_PARAMS_FAILED"))?;
    js_sys::Reflect::set(
        &params,
        &JsValue::from_str("additionalData"),
        &js_sys::Uint8Array::from(aad),
    )
    .map_err(|_| JsError::new("MLS_WEBCRYPTO_PARAMS_FAILED"))?;
    js_sys::Reflect::set(
        &params,
        &JsValue::from_str("tagLength"),
        &JsValue::from_f64(128.0),
    )
    .map_err(|_| JsError::new("MLS_WEBCRYPTO_PARAMS_FAILED"))?;
    Ok(params)
}

async fn aes_gcm(
    operation: &str,
    key: &CryptoKey,
    input: &[u8],
    iv: &[u8],
    aad: &[u8],
) -> Result<Vec<u8>, JsError> {
    validate_wrapping_key(key)?;
    let subtle = crypto()?.subtle();
    let method: js_sys::Function =
        js_sys::Reflect::get(subtle.as_ref(), &JsValue::from_str(operation))
            .map_err(|_| JsError::new("MLS_WEBCRYPTO_UNAVAILABLE"))?
            .dyn_into()
            .map_err(|_| JsError::new("MLS_WEBCRYPTO_UNAVAILABLE"))?;
    let params = aes_gcm_params(iv, aad)?;
    let input = js_sys::Uint8Array::from(input);
    let promise: js_sys::Promise = method
        .call3(
            subtle.as_ref(),
            params.as_ref(),
            key.as_ref(),
            input.as_ref(),
        )
        .map_err(|_| JsError::new("MLS_VAULT_CRYPTO_FAILED"))?
        .dyn_into()
        .map_err(|_| JsError::new("MLS_VAULT_CRYPTO_FAILED"))?;
    let result = JsFuture::from(promise)
        .await
        .map_err(|_| JsError::new("MLS_VAULT_CRYPTO_FAILED"))?;
    Ok(js_sys::Uint8Array::new(&result).to_vec())
}

fn vault_plaintext(
    identity: &[u8],
    signer_public_key: &[u8],
    group_id: &[u8],
    provider_state: &[u8],
) -> Result<Vec<u8>, JsError> {
    let mut output = Vec::new();
    output.extend_from_slice(VAULT_PLAINTEXT_MAGIC);
    output.extend_from_slice(&VAULT_SCHEMA_VERSION.to_be_bytes());
    output.extend_from_slice(&CURRENT_VERSION.to_be_bytes());
    append_bound_bytes(&mut output, identity)?;
    append_bound_bytes(&mut output, signer_public_key)?;
    append_bound_bytes(&mut output, group_id)?;
    append_bound_bytes(&mut output, provider_state)?;
    Ok(output)
}

fn parse_vault_plaintext(
    input: &[u8],
) -> Result<(Vec<u8>, Vec<u8>, Vec<u8>, SealedWasmStorageProvider), JsError> {
    fn take<'a>(input: &'a [u8], cursor: &mut usize, length: usize) -> Result<&'a [u8], JsError> {
        let end = cursor
            .checked_add(length)
            .filter(|end| *end <= input.len())
            .ok_or_else(|| JsError::new("MLS_VAULT_PLAINTEXT_INVALID"))?;
        let result = &input[*cursor..end];
        *cursor = end;
        Ok(result)
    }
    fn take_vec(input: &[u8], cursor: &mut usize) -> Result<Vec<u8>, JsError> {
        let length = u32::from_be_bytes(
            take(input, cursor, 4)?
                .try_into()
                .map_err(|_| JsError::new("MLS_VAULT_PLAINTEXT_INVALID"))?,
        );
        Ok(take(
            input,
            cursor,
            usize::try_from(length).map_err(|_| JsError::new("MLS_VAULT_PLAINTEXT_INVALID"))?,
        )?
        .to_vec())
    }

    let mut cursor = 0;
    if take(input, &mut cursor, VAULT_PLAINTEXT_MAGIC.len())? != VAULT_PLAINTEXT_MAGIC {
        return Err(JsError::new("MLS_VAULT_PLAINTEXT_INVALID"));
    }
    let schema = u16::from_be_bytes(
        take(input, &mut cursor, 2)?
            .try_into()
            .map_err(|_| JsError::new("MLS_VAULT_PLAINTEXT_INVALID"))?,
    );
    let storage_version = u16::from_be_bytes(
        take(input, &mut cursor, 2)?
            .try_into()
            .map_err(|_| JsError::new("MLS_VAULT_PLAINTEXT_INVALID"))?,
    );
    if schema != VAULT_SCHEMA_VERSION || storage_version != CURRENT_VERSION {
        return Err(JsError::new("MLS_VAULT_SCHEMA_MISMATCH"));
    }
    let identity = take_vec(input, &mut cursor)?;
    let signer_public_key = take_vec(input, &mut cursor)?;
    let group_id = take_vec(input, &mut cursor)?;
    let mut provider_bytes = take_vec(input, &mut cursor)?;
    if cursor != input.len() {
        provider_bytes.zeroize();
        return Err(JsError::new("MLS_VAULT_PLAINTEXT_INVALID"));
    }
    let provider = SealedWasmStorageProvider::restore_plaintext(&provider_bytes)
        .map_err(|error| js_error("MLS_VAULT_PROVIDER_STATE_INVALID", error));
    provider_bytes.zeroize();
    Ok((identity, signer_public_key, group_id, provider?))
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

fn secure_random(provider: &impl OpenMlsProvider, length: usize) -> Result<Vec<u8>, JsError> {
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
pub struct SealedProviderEnvelope {
    magic: String,
    schema_version: u16,
    storage_version: u16,
    account_id: String,
    device_key_id: String,
    project_id: String,
    group_id: String,
    epoch: u64,
    iv: Vec<u8>,
    ciphertext: Vec<u8>,
}

#[wasm_bindgen]
impl SealedProviderEnvelope {
    #[wasm_bindgen(constructor)]
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        magic: String,
        schema_version: u16,
        storage_version: u16,
        account_id: String,
        device_key_id: String,
        project_id: String,
        group_id: String,
        epoch: u64,
        iv: Vec<u8>,
        ciphertext: Vec<u8>,
    ) -> Result<SealedProviderEnvelope, JsError> {
        if iv.len() != 12 || ciphertext.len() < 16 {
            return Err(JsError::new("MLS_VAULT_ENVELOPE_INVALID"));
        }
        Ok(Self {
            magic,
            schema_version,
            storage_version,
            account_id,
            device_key_id,
            project_id,
            group_id,
            epoch,
            iv,
            ciphertext,
        })
    }

    #[wasm_bindgen(getter)]
    pub fn magic(&self) -> String {
        self.magic.clone()
    }
    #[wasm_bindgen(getter, js_name = schemaVersion)]
    pub fn schema_version(&self) -> u16 {
        self.schema_version
    }
    #[wasm_bindgen(getter, js_name = storageVersion)]
    pub fn storage_version(&self) -> u16 {
        self.storage_version
    }
    #[wasm_bindgen(getter, js_name = accountId)]
    pub fn account_id(&self) -> String {
        self.account_id.clone()
    }
    #[wasm_bindgen(getter, js_name = deviceKeyId)]
    pub fn device_key_id(&self) -> String {
        self.device_key_id.clone()
    }
    #[wasm_bindgen(getter, js_name = projectId)]
    pub fn project_id(&self) -> String {
        self.project_id.clone()
    }
    #[wasm_bindgen(getter, js_name = groupId)]
    pub fn group_id(&self) -> String {
        self.group_id.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn epoch(&self) -> u64 {
        self.epoch
    }
    #[wasm_bindgen(getter)]
    pub fn iv(&self) -> Vec<u8> {
        self.iv.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn ciphertext(&self) -> Vec<u8> {
        self.ciphertext.clone()
    }
}

#[wasm_bindgen]
pub struct AddMemberOutput {
    commit: Vec<u8>,
    welcome: Vec<u8>,
    epoch: u64,
}

#[wasm_bindgen]
pub struct ProposalOutput {
    proposal: Vec<u8>,
    proposal_reference: String,
}

#[wasm_bindgen]
impl ProposalOutput {
    #[wasm_bindgen(getter)]
    pub fn proposal(&self) -> Vec<u8> {
        self.proposal.clone()
    }
    #[wasm_bindgen(getter, js_name = proposalReference)]
    pub fn proposal_reference(&self) -> String {
        self.proposal_reference.clone()
    }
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
    let provider = SealedOpenMlsProvider::default();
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

    let provider = SealedOpenMlsProvider::default();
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
        .build(CIPHERSUITE, &provider, &signer, credential_with_key.clone())
        .map_err(|error| js_error("MLS_KEY_PACKAGE_GENERATION_FAILED", error))?;
    let key_package = key_package_bundle.key_package();
    let key_package_bytes = serialize_message(key_package, "MLS_KEY_PACKAGE_SERIALIZATION_FAILED")?;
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
                identity: identity.as_bytes().to_vec(),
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
pub fn add_member(
    group_handle: &str,
    key_package_bytes: &[u8],
) -> Result<AddMemberOutput, JsError> {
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
pub fn propose_add_member(
    group_handle: &str,
    key_package_bytes: &[u8],
) -> Result<ProposalOutput, JsError> {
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
            let (proposal, proposal_reference) = group_state
                .group
                .propose_add_member(&identity.provider, &identity.signer, &key_package)
                .map_err(|error| js_error("MLS_ADD_PROPOSAL_FAILED", error))?;
            Ok(ProposalOutput {
                proposal: serialize_message(&proposal, "MLS_PROPOSAL_SERIALIZATION_FAILED")?,
                proposal_reference: format!(
                    "mlsproposal_{}",
                    bytes_to_hex(proposal_reference.as_slice())
                ),
            })
        })();
        state.groups.insert(group_handle.to_owned(), group_state);
        result
    })
}

#[wasm_bindgen]
pub fn propose_update(group_handle: &str) -> Result<ProposalOutput, JsError> {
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
            let (proposal, proposal_reference) = group_state
                .group
                .propose_self_update(
                    &identity.provider,
                    &identity.signer,
                    LeafNodeParameters::default(),
                )
                .map_err(|error| js_error("MLS_UPDATE_PROPOSAL_FAILED", error))?;
            Ok(ProposalOutput {
                proposal: serialize_message(&proposal, "MLS_PROPOSAL_SERIALIZATION_FAILED")?,
                proposal_reference: format!(
                    "mlsproposal_{}",
                    bytes_to_hex(proposal_reference.as_slice())
                ),
            })
        })();
        state.groups.insert(group_handle.to_owned(), group_state);
        result
    })
}

#[wasm_bindgen]
pub fn propose_remove_member(
    group_handle: &str,
    leaf_index: u32,
) -> Result<ProposalOutput, JsError> {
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
            let (proposal, proposal_reference) = group_state
                .group
                .propose_remove_member(
                    &identity.provider,
                    &identity.signer,
                    LeafNodeIndex::new(leaf_index),
                )
                .map_err(|error| js_error("MLS_REMOVE_PROPOSAL_FAILED", error))?;
            Ok(ProposalOutput {
                proposal: serialize_message(&proposal, "MLS_PROPOSAL_SERIALIZATION_FAILED")?,
                proposal_reference: format!(
                    "mlsproposal_{}",
                    bytes_to_hex(proposal_reference.as_slice())
                ),
            })
        })();
        state.groups.insert(group_handle.to_owned(), group_state);
        result
    })
}

#[wasm_bindgen]
pub fn remove_member(group_handle: &str, leaf_index: u32) -> Result<AddMemberOutput, JsError> {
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
            let (commit, welcome, _) = group_state
                .group
                .remove_members(
                    &identity.provider,
                    &identity.signer,
                    &[LeafNodeIndex::new(leaf_index)],
                )
                .map_err(|error| js_error("MLS_REMOVE_MEMBER_FAILED", error))?;
            let commit = serialize_message(&commit, "MLS_COMMIT_SERIALIZATION_FAILED")?;
            let welcome = match welcome {
                Some(welcome) => serialize_message(&welcome, "MLS_WELCOME_SERIALIZATION_FAILED")?,
                None => Vec::new(),
            };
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
pub fn process_proposal(group_handle: &str, proposal_bytes: &[u8]) -> Result<String, JsError> {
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
            let message = MlsMessageIn::tls_deserialize(&mut proposal_bytes.as_ref())
                .map_err(|error| js_error("MLS_PROPOSAL_INVALID", error))?;
            let protocol_message: ProtocolMessage = match message.extract() {
                MlsMessageBodyIn::PublicMessage(message) => message.into(),
                MlsMessageBodyIn::PrivateMessage(message) => message.into(),
                _ => return Err(JsError::new("MLS_PROPOSAL_MESSAGE_TYPE_INVALID")),
            };
            if protocol_message.epoch().as_u64() != epoch(&group_state.group) {
                return Err(JsError::new("MLS_EPOCH_MISMATCH"));
            }
            let processed = group_state
                .group
                .process_message(&identity.provider, protocol_message)
                .map_err(|error| js_error("MLS_PROPOSAL_PROCESS_FAILED", error))?;
            match processed.into_content() {
                ProcessedMessageContent::ProposalMessage(proposal) => {
                    group_state
                        .group
                        .store_pending_proposal(identity.provider.storage(), *proposal)
                        .map_err(|error| js_error("MLS_PROPOSAL_STORAGE_FAILED", error))?;
                    Ok("mlsproposal_processed".to_owned())
                }
                _ => Err(JsError::new("MLS_PROPOSAL_MESSAGE_TYPE_INVALID")),
            }
        })();
        state.groups.insert(group_handle.to_owned(), group_state);
        result
    })
}

#[wasm_bindgen]
pub fn commit_pending_proposals(group_handle: &str) -> Result<AddMemberOutput, JsError> {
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
            let (commit, welcome, _) = group_state
                .group
                .commit_to_pending_proposals(&identity.provider, &identity.signer)
                .map_err(|error| js_error("MLS_PENDING_COMMIT_FAILED", error))?;
            Ok(AddMemberOutput {
                commit: serialize_message(&commit, "MLS_COMMIT_SERIALIZATION_FAILED")?,
                welcome: match welcome {
                    Some(welcome) => {
                        serialize_message(&welcome, "MLS_WELCOME_SERIALIZATION_FAILED")?
                    }
                    None => Vec::new(),
                },
                epoch: epoch(&group_state.group),
            })
        })();
        state.groups.insert(group_handle.to_owned(), group_state);
        result
    })
}

#[wasm_bindgen]
pub fn merge_pending_commit(group_handle: &str) -> Result<u64, JsError> {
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
            group_state
                .group
                .merge_pending_commit(&identity.provider)
                .map_err(|error| js_error("MLS_COMMIT_MERGE_FAILED", error))?;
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
pub fn current_members(group_handle: &str) -> Result<Vec<u32>, JsError> {
    STATE.with(|state| {
        let state = state.borrow();
        let group = state
            .groups
            .get(group_handle)
            .ok_or_else(|| JsError::new("MLS_GROUP_HANDLE_INVALID"))?;
        Ok(group
            .group
            .members()
            .map(|member| member.index.u32())
            .collect())
    })
}

#[wasm_bindgen]
pub async fn seal_provider_state(
    crypto_key_handle: CryptoKey,
    account_id: String,
    device_key_id: String,
    project_id: String,
    group_id: String,
) -> Result<SealedProviderEnvelope, JsError> {
    validate_wrapping_key(&crypto_key_handle)?;
    let (sealed_epoch, identity, signer_public_key, raw_group_id, mut provider_bytes) = STATE
        .with(|state| {
            let state = state.borrow();
            let mut matches = state.groups.values().filter(|candidate| {
                format!(
                    "mlsgroupid_{}",
                    bytes_to_hex(candidate.group.group_id().as_slice())
                ) == group_id
            });
            let group = matches
                .next()
                .ok_or_else(|| JsError::new("MLS_GROUP_ID_INVALID"))?;
            if matches.next().is_some() {
                return Err(JsError::new("MLS_GROUP_ID_AMBIGUOUS"));
            }
            let identity_state = state
                .identities
                .get(&group.identity_handle)
                .ok_or_else(|| JsError::new("MLS_IDENTITY_HANDLE_INVALID"))?;
            Ok((
                epoch(&group.group),
                identity_state.identity.clone(),
                identity_state.signer.public().to_vec(),
                group.group.group_id().as_slice().to_vec(),
                identity_state
                    .provider
                    .storage
                    .seal_plaintext()
                    .map_err(|error| js_error("MLS_VAULT_PROVIDER_SEAL_FAILED", error))?,
            ))
        })?;
    let mut plaintext = vault_plaintext(
        &identity,
        &signer_public_key,
        &raw_group_id,
        &provider_bytes,
    )?;
    provider_bytes.zeroize();
    let aad = vault_aad(
        &account_id,
        &device_key_id,
        &project_id,
        &group_id,
        sealed_epoch,
    )?;
    let mut iv = vec![0u8; 12];
    crypto()?
        .get_random_values_with_u8_array(&mut iv)
        .map_err(|_| JsError::new("MLS_SECURE_RANDOM_UNAVAILABLE"))?;
    let encrypted = aes_gcm("encrypt", &crypto_key_handle, &plaintext, &iv, &aad).await;
    plaintext.zeroize();
    let ciphertext = encrypted?;
    Ok(SealedProviderEnvelope {
        magic: VAULT_MAGIC.to_owned(),
        schema_version: VAULT_SCHEMA_VERSION,
        storage_version: CURRENT_VERSION,
        account_id,
        device_key_id,
        project_id,
        group_id,
        epoch: sealed_epoch,
        iv,
        ciphertext,
    })
}

#[wasm_bindgen]
pub async fn restore_provider_state(
    crypto_key_handle: CryptoKey,
    sealed_envelope: &SealedProviderEnvelope,
    expected_account_id: String,
    expected_device_key_id: String,
    expected_project_id: String,
    expected_group_id: String,
) -> Result<GroupOutput, JsError> {
    validate_wrapping_key(&crypto_key_handle)?;
    if sealed_envelope.magic != VAULT_MAGIC
        || sealed_envelope.schema_version != VAULT_SCHEMA_VERSION
        || sealed_envelope.storage_version != CURRENT_VERSION
        || sealed_envelope.iv.len() != 12
        || sealed_envelope.ciphertext.len() < 16
    {
        return Err(JsError::new("MLS_VAULT_ENVELOPE_INVALID"));
    }
    if sealed_envelope.account_id != expected_account_id
        || sealed_envelope.device_key_id != expected_device_key_id
        || sealed_envelope.project_id != expected_project_id
        || sealed_envelope.group_id != expected_group_id
    {
        return Err(JsError::new("MLS_VAULT_BINDING_MISMATCH"));
    }
    let expected_raw_group_id = group_id_bytes(&expected_group_id)?;
    let aad = vault_aad(
        &expected_account_id,
        &expected_device_key_id,
        &expected_project_id,
        &expected_group_id,
        sealed_envelope.epoch,
    )?;
    let mut plaintext = aes_gcm(
        "decrypt",
        &crypto_key_handle,
        &sealed_envelope.ciphertext,
        &sealed_envelope.iv,
        &aad,
    )
    .await?;
    let parsed = parse_vault_plaintext(&plaintext);
    plaintext.zeroize();
    let (identity, signer_public_key, raw_group_id, provider_storage) = parsed?;
    if raw_group_id != expected_raw_group_id {
        return Err(JsError::new("MLS_VAULT_BINDING_MISMATCH"));
    }

    let provider = SealedOpenMlsProvider {
        crypto: RustCrypto::default(),
        storage: provider_storage,
    };
    let signer = SignatureKeyPair::read(
        provider.storage(),
        &signer_public_key,
        SignatureScheme::ED25519,
    )
    .ok_or_else(|| JsError::new("MLS_VAULT_SIGNER_MISSING"))?;
    let credential_with_key = CredentialWithKey {
        credential: BasicCredential::new(identity.clone()).into(),
        signature_key: signer_public_key.into(),
    };
    let group_id_value = GroupId::from_slice(&raw_group_id);
    let group = MlsGroup::load(provider.storage(), &group_id_value)
        .map_err(|error| js_error("MLS_VAULT_GROUP_LOAD_FAILED", error))?
        .ok_or_else(|| JsError::new("MLS_VAULT_GROUP_MISSING"))?;
    if epoch(&group) != sealed_envelope.epoch {
        return Err(JsError::new("MLS_VAULT_EPOCH_MISMATCH"));
    }

    let identity_handle = format!("mlscred_{}", bytes_to_hex(&secure_random(&provider, 16)?));
    let group_handle = format!("mlsgroup_{}", bytes_to_hex(&secure_random(&provider, 16)?));
    let output = GroupOutput {
        handle: group_handle.clone(),
        group_id: expected_group_id,
        epoch: epoch(&group),
    };
    STATE.with(|state| {
        let mut state = state.borrow_mut();
        if state
            .identities
            .insert(
                identity_handle.clone(),
                DeviceCredentialState {
                    provider,
                    signer,
                    credential_with_key,
                    identity,
                },
            )
            .is_some()
        {
            return Err(JsError::new("MLS_HANDLE_COLLISION"));
        }
        if state
            .groups
            .insert(
                group_handle,
                GroupState {
                    identity_handle,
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
    STATE.with(|state| {
        let mut state = state.borrow_mut();
        let Some(mut group_state) = state.groups.remove(group_handle) else {
            return false;
        };
        let Some(identity) = state.identities.get(&group_state.identity_handle) else {
            return false;
        };
        group_state
            .group
            .delete(identity.provider.storage())
            .is_ok()
    })
}
