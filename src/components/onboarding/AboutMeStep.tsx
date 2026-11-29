import { useState } from "react";
import type { FormEvent } from "react";

import { updateProfile } from "../../api/profileApi";

interface Props {
  bio: string;
  onBioChange: (value: string) => void;
  onNext: () => void;
  onBack?: () => void;
}

export default function AboutMeStep({ bio, onBioChange, onNext, onBack }: Props) {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!bio.trim()) {
      setError("Please write something about yourself.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      await updateProfile(bio.trim());
      onNext();
    } catch {
      setError("Could not save your profile.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h1>Tell us about yourself</h1>

      <p>Write a short introduction about yourself.</p>

      <form onSubmit={handleSubmit}>
        <textarea
          value={bio}
          onChange={(event) => onBioChange(event.target.value)}
          placeholder="Write something about yourself..."
          rows={6}
        />

        {error && <p>{error}</p>}

        <div className="onboarding-actions">
          {onBack && (
            <button
              type="button"
              className="onboarding-back-button"
              onClick={onBack}
            >
              Back
            </button>
          )}

          <button type="submit" className="onboarding-next-button" disabled={loading}>
            {loading ? "Saving..." : "Continue"}
          </button>
        </div>
      </form>
    </div>
  );
}