import { createContext, useContext, useState, useCallback } from "react";
import ConfirmModal from "../components/ConfirmModal";

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);

  const showConfirm = useCallback(
    ({
      title,
      message,
      type = "danger",
      confirmLabel = "Confirm",
      cancelLabel = "Cancel",
      input = null,
    }) =>
      new Promise((resolve) => {
        setState({
          title,
          message,
          type,
          confirmLabel,
          cancelLabel,
          input,
          // With an input it resolves to the text (or null on cancel),
          // otherwise to true / false as before.
          onConfirm: (value) => {
            setState(null);
            resolve(input ? value : true);
          },
          onCancel: () => {
            setState(null);
            resolve(input ? null : false);
          },
        });
      }),
    [],
  );

  return (
    <ConfirmContext.Provider value={showConfirm}>
      {children}
      {state && <ConfirmModal {...state} />}
    </ConfirmContext.Provider>
  );
}

export const useConfirm = () => {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used inside ConfirmProvider");
  return ctx;
};
