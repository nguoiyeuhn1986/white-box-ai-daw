use std::{cell::RefCell, collections::HashMap};

use openmls::{
    credentials::{BasicCredential, CredentialWithKey},
    key_packages::KeyPackage,
};
use openmls_basic_credential::SignatureKeyPair;
use openmls_rust_crypto::OpenMlsRustCrypto;
use openmls_traits::{
    random::OpenMlsRand,
    types::{Ciphersuite, SignatureScheme},
    OpenMlsProvider,
};
use tls_codec::Serialize;
use wasm_bindgen::prelude::*;

const MLS_PROTOCOL_VERSION: u16 = 1;
const MLS_CIPHER_SUITE_ID: u16 = 0x0001;
const PERSISTENCE_CAPABILITY: &str = "ephemeral";
const CIPHERSUITE: Ciphersuite =
    Ciphersuite::MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519;

struct DeviceCredentialState {
    _provider: OpenMlsRustCrypto,
    _signer: SignatureKeyPair,
}

thread_local! {
    static DEVICE_CREDENTIALS: RefCell<HashMap<String, DeviceCredentialState>> =
        RefCell::new(HashMap::new());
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
            "MLS_DURABLE_PERSISTENCE_UNAVAILABLE: Phase 14.2 is ephemeral",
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
    let credential_bytes = credential_with_key
        .credential
        .tls_serialize_detached()
        .map_err(|error| js_error("MLS_CREDENTIAL_SERIALIZATION_FAILED", error))?;
    let signature_public_key = credential_with_key.signature_key.as_slice().to_vec();

    let key_package_bundle = KeyPackage::builder()
        .build(
            CIPHERSUITE,
            &provider,
            &signer,
            credential_with_key,
        )
        .map_err(|error| js_error("MLS_KEY_PACKAGE_GENERATION_FAILED", error))?;
    let key_package = key_package_bundle.key_package();
    let key_package_bytes = key_package
        .tls_serialize_detached()
        .map_err(|error| js_error("MLS_KEY_PACKAGE_SERIALIZATION_FAILED", error))?;
    let key_package_reference = key_package
        .hash_ref(provider.crypto())
        .map_err(|error| js_error("MLS_KEY_PACKAGE_REFERENCE_FAILED", error))?;

    let handle = format!("mlscred_{}", bytes_to_hex(&secure_random(&provider, 16)?));
    let was_replaced = DEVICE_CREDENTIALS.with(|states| {
        states.borrow_mut().insert(
            handle.clone(),
            DeviceCredentialState {
                _provider: provider,
                _signer: signer,
            },
        )
    });
    if was_replaced.is_some() {
        return Err(JsError::new(
            "MLS_HANDLE_COLLISION: secure random handle was not unique",
        ));
    }

    Ok(DeviceCredentialOutput {
        handle,
        credential_bytes,
        signature_public_key,
        key_package_bytes,
        key_package_reference: format!(
            "mlskp_{}",
            bytes_to_hex(key_package_reference.as_slice())
        ),
    })
}

#[wasm_bindgen]
pub fn has_handle(handle: &str) -> bool {
    DEVICE_CREDENTIALS.with(|states| states.borrow().contains_key(handle))
}

#[wasm_bindgen]
pub fn dispose(handle: &str) -> bool {
    DEVICE_CREDENTIALS.with(|states| states.borrow_mut().remove(handle).is_some())
}
