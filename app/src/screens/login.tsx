import { useContext, useState } from "react";
import { AppContext } from "../context.ts";
import { MasterKeyPair, MasterKeyPublic } from "@biko-jobs/api-client";
import { Page } from "../components/page.tsx";
import { Spinner } from "../components/blob-loader.tsx";
import { clientPairing as navigationClientPairing, serialize } from "../navigation/state.ts";
import { QRCodeSVG } from "qrcode.react";
import {
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalConfirmButton,
  ModalDismissButton,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "../components/modal.tsx";
import { isLoading, type ServerPairingState } from "../service-state/state.ts";
import { Jdenticon } from "../components/jdenticon.tsx";

export function Login() {
  const { state, dispatch } = useContext(AppContext);
  const { loginState } = state;
  if (loginState.masterKeys === "not loaded") {
    return (
      <Page>
        <Spinner />
      </Page>
    );
  }
  function submit(key: MasterKeyPublic, password: string) {
    dispatch({ type: "login/begin password login flow", masterKey: key, password });
  }
  let connected: MasterKeyPair | "ephemeral" | undefined;
  let pairingState: ServerPairingState | undefined = undefined;
  switch (loginState.login?.type) {
    case undefined:
    case "loading":
      connected = undefined;
      break;
    case "ephemeral":
      connected = "ephemeral";
      break;
    case "master key":
      connected = loginState.login.masterKey;
      pairingState = loginState.login.pairingState;
      break;
  }
  const loading = loginState.login?.type === "loading";
  return (
    <Page>
      <div>
        <h3>Login</h3>
        <hr />
        <LoginForm
          masterKeys={loginState.masterKeys}
          onSubmit={submit}
          connected={connected}
          loading={loading}
        />
      </div>
      {connected instanceof MasterKeyPair && (
        <div className="mt-4">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              dispatch({ type: "pairing/server/begin pairing", channelId: crypto.randomUUID() })
            }
            disabled={isLoading(state)}
          >
            Pair new device
          </button>
          {pairingState !== undefined && (
            <PairingServerDisplay
              state={pairingState}
              onCancel={() => dispatch({ type: "pairing/server/pairing canceled" })}
              onApprove={() => dispatch({ type: "pairing/server/approve" })}
              onReject={() => dispatch({ type: "pairing/server/reject" })}
            />
          )}
        </div>
      )}
    </Page>
  );
}

export function LoginForm({
  masterKeys,
  onSubmit,
  connected,
  loading,
}: {
  masterKeys: Array<{ key: MasterKeyPublic; savedPassword: string | undefined }>;
  onSubmit: (key: MasterKeyPublic, password: string) => void;
  connected: MasterKeyPair | "ephemeral" | undefined;
  loading: boolean;
}) {
  const [selectedKey, setSelectedKey] = useState<
    { key: MasterKeyPublic; savedPassword: string | undefined } | undefined
  >(undefined);
  function submit(password: string) {
    if (selectedKey === undefined) {
      return;
    }
    onSubmit(selectedKey.key, password);
  }
  return (
    <>
      <KeyList
        keys={masterKeys.map(({ key }) => key)}
        selected={selectedKey?.key}
        connected={connected}
        onSelect={(uuid) => setSelectedKey(masterKeys.find((k) => k.key.uuid === uuid))}
      />
      {selectedKey !== undefined && (
        <div className="mt-2">
          <Credentials
            key={selectedKey?.key.uuid}
            savedPassword={selectedKey?.savedPassword}
            onSubmit={submit}
            connected={
              connected instanceof MasterKeyPair && connected.uuid === selectedKey.key.uuid
            }
            loading={loading}
          />
        </div>
      )}
    </>
  );
}

export function KeyList({
  keys,
  selected,
  connected,
  onSelect,
}: {
  keys: MasterKeyPublic[];
  selected: MasterKeyPublic | "ephemeral" | undefined;
  connected: MasterKeyPair | "ephemeral" | undefined;
  onSelect: (keyUUID: string) => void;
}) {
  return (
    <>
      {keys.length === 0 && <div className="mb-2">No master keys available</div>}
      <div className="list-group">
        {keys.map((key) => (
          <a
            href="#"
            className={"list-group-item p-2 d-flex" + (selected === key ? " active" : "")}
            key={key.uuid}
            onClick={(e) => {
              e.preventDefault();
              onSelect(key.uuid);
            }}
          >
            {connected instanceof MasterKeyPublic && connected.uuid === key.uuid && (
              <div>
                <i className="bi bi-link-45deg me-2" />
              </div>
            )}
            <div className="flex-grow-1">{key.name}</div>
            <div>
              <i className="bi bi-chevron-right" />
            </div>
          </a>
        ))}
      </div>
    </>
  );
}

export function Credentials({
  savedPassword,
  onSubmit,
  connected,
  loading,
}: {
  savedPassword: string | undefined;
  onSubmit: (password: string) => void;
  connected: boolean;
  loading: boolean;
}) {
  const [passwordReveal, setPasswordReveal] = useState(false);
  const [password, setPassword] = useState(savedPassword ?? "");
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <div className="mb-4">
        <label className="form-label" htmlFor="password">
          Password
        </label>
        <div className="d-flex">
          <input
            className="form-control rounded-end-0 fs-4"
            type={passwordReveal ? "text" : "password"}
            id="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading || connected}
          />
          <button
            type="button"
            className="btn btn-secondary rounded-start-0 fs-4"
            onClick={() => setPasswordReveal(!passwordReveal)}
          >
            {passwordReveal ? (
              <i className="bi bi-eye-fill" />
            ) : (
              <i className="bi bi-eye-slash-fill" />
            )}
          </button>
        </div>
      </div>
      <div className="d-flex align-items-center">
        {connected ? (
          <button type="button" className="btn btn-primary fs-4" disabled>
            Connected
          </button>
        ) : (
          <button
            type="submit"
            className="btn btn-primary fs-4"
            disabled={password.length === 0 || loading}
            onClick={() => onSubmit(password)}
          >
            Connect
          </button>
        )}
        {loading && (
          <div className="ms-2">
            <Spinner />
          </div>
        )}
      </div>
      {/* TODO surface wrong password */}
      {/*loginResult === "wrong password" && (
        <div className="mt-3 alert alert-danger">Wrong password</div>
      )*/}
    </form>
  );
}

function PairingServerDisplay({
  state,
  onCancel,
  onApprove,
  onReject,
}: {
  state: ServerPairingState;
  onCancel: () => void;
  onApprove: () => void;
  onReject: () => void;
}) {
  if (state.type === "not pairing") return <></>;
  if (state.type === "pairing") {
    if (state.channel === "loading") {
      return (
        <div className="text-center">
          <Spinner />
        </div>
      );
    } else {
      const hash = serialize(navigationClientPairing(state.channel.channelId));
      const url = new URL(window.location.href);
      url.hash = hash;
      return (
        <Modal onDismiss={() => onCancel()}>
          <ModalHeader>
            <ModalTitle>Pairing</ModalTitle>
            <ModalCloseButton />
          </ModalHeader>
          <ModalBody>
            <QRCodeSVG
              value={url.toString()}
              className="d-block m-auto p-2 border rounded mt-2"
              height={300}
              width={300}
            />
            {import.meta.env.DEV && (
              <div>
                <a href={url.toString()} target="_blank">
                  {url.toString()}
                </a>
              </div>
            )}
          </ModalBody>
          <ModalFooter>
            <ModalDismissButton>Cancel</ModalDismissButton>
          </ModalFooter>
        </Modal>
      );
    }
  }
  if (state.type === "approving") {
    return (
      <Modal onDismiss={() => onReject()} onConfirm={() => onApprove()}>
        <ModalHeader>
          <ModalTitle>Pairing request</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <div className="fs-5 mb-2">
            Check that this image matches the one on the device to be paired:
          </div>
          <Jdenticon
            value={state.clientFingerprint}
            width={150}
            height={150}
            className="d-block mx-auto p-2 border rounded"
          />
        </ModalBody>
        <ModalFooter>
          <ModalConfirmButton className="btn btn-success fs-5">Approve</ModalConfirmButton>
          <ModalDismissButton className="btn btn-secondary fs-5">Cancel</ModalDismissButton>
        </ModalFooter>
      </Modal>
    );
  }
  return state satisfies never;
}
