import { toast } from "sonner";
import { Link } from "react-router-dom";
import Modal, { ModalFooter } from "./Modal";

// The link people use to add themselves to the staff pool.
export default function SharePoolLink({ company, off, onClose }) {
  const link = `${window.location.origin}/join`;
  const message = `School run work with ${company || "us"}: add your details here ${link}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Link copied.");
    } catch {
      document.getElementById("pool-link")?.select();
      toast.info("Press and hold the link to copy it.");
    }
  };

  return (
    <Modal title="Share link" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Anyone with this link can send you their details. They show as New
          until you accept them.
        </p>
        {off && (
          <p className="alert-warn !p-3 text-sm text-amber-900 dark:text-amber-200">
            The link is switched off, so nobody can use it. Turn it on in{" "}
            <Link to="/settings" className="underline font-medium">
              Settings
            </Link>
            .
          </p>
        )}
        <input
          id="pool-link"
          className="input"
          readOnly
          aria-label="Link"
          value={link}
          onFocus={(e) => e.target.select()}
        />
      </div>
      <ModalFooter>
        <a
          className="btn-secondary"
          href={link}
          target="_blank"
          rel="noreferrer"
        >
          Open
        </a>
        <a
          className="btn-secondary"
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noreferrer"
        >
          💬 WhatsApp
        </a>
        <button type="button" className="btn-primary" onClick={copy}>
          Copy link
        </button>
      </ModalFooter>
    </Modal>
  );
}
