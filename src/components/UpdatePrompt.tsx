import { trackEvent } from '../helpers/analytics';
import { useUpdateOffer } from '../helpers/appUpdate';

const UpdatePrompt = () => {
  const offer = useUpdateOffer();

  if (!offer) {
    return null;
  }

  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-[#1c1f24] text-white text-sm px-4 py-3 rounded-xl shadow-lg z-50 whitespace-nowrap"
    >
      <span>A new version is available.</span>
      <button
        onClick={() => {
          trackEvent('pwa_update_accepted');
          offer.apply();
        }}
        className="cursor-pointer bg-white text-[#1c1f24] font-semibold px-3 py-1 rounded-lg hover:bg-gray-200 transition-colors"
      >
        Update
      </button>
      <button
        onClick={offer.dismiss}
        className="cursor-pointer text-gray-400 hover:text-white transition-colors leading-none"
        aria-label="Dismiss"
      >
        ✕
      </button>
    </div>
  );
};

export default UpdatePrompt;
