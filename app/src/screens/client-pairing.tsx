import { useContext, useEffect } from "react";
import { AppContext } from "../context.ts";
import type { ClientChannel as PairingClientChannel } from "@biko-jobs/api-client/pairing.ts";
import { Spinner } from "../components/blob-loader.tsx";
import {
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalDismissButton,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from "../components/modal.tsx";
import { initialState as initialNavigationState } from "../navigation/state.ts";
import { Jdenticon } from "../components/jdenticon.tsx";

export function ClientPairing({ channelId }: { channelId: string }) {
  const { state, dispatch, navigate } = useContext(AppContext);
  useEffect(() => {
    dispatch({
      type: "pairing/client/begin pairing",
      channelId,
    });
  }, [dispatch, channelId]);
  if (state.loginState.login.type !== "client pairing") return <></>;
  return (
    <PairingClientDisplay
      channel={state.loginState.login.channel}
      onCancel={() => {
        dispatch({ type: "pairing/client/cancel pairing" });
        navigate(initialNavigationState);
      }}
    />
  );
}

function PairingClientDisplay({
  channel,
  onCancel,
}: {
  channel: "loading" | PairingClientChannel;
  onCancel: () => void;
}) {
  return (
    <Modal onDismiss={() => onCancel()}>
      <ModalHeader>
        <ModalTitle>Pairing</ModalTitle>
        <ModalCloseButton />
      </ModalHeader>
      <ModalBody>
        <div className="mb-2 fs-5">The image on the approving device should match this one:</div>
        <div>
          {channel === "loading" ? (
            <div className="text-center">
              <Spinner />
            </div>
          ) : (
            <Jdenticon
              value={channel.fingerprint}
              width={150}
              height={150}
              className="d-block mx-auto p-2 rounded border"
            />
          )}
        </div>
      </ModalBody>
      <ModalFooter>
        <ModalDismissButton className="btn btn-danger fs-5">Cancel pairing</ModalDismissButton>
      </ModalFooter>
    </Modal>
  );
}
