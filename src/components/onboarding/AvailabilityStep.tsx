import { useState } from "react";
import type { FormEvent } from "react";

import {
  addAvailability,
  updateMaxSessionDuration,
} from "../../api/profileApi";

interface Props {
  maxDuration: number;
  day: string;
  startTime: string;
  endTime: string;
  onMaxDurationChange: (value: number) => void;
  onDayChange: (value: string) => void;
  onStartTimeChange: (value: string) => void;
  onEndTimeChange: (value: string) => void;
  onBack?: () => void;
  onFinish: () => Promise<void>;
}

function getMinimumEndTime(startTime: string) {
  const [hours, minutes] = startTime.split(":").map(Number);
  const minimumMinutes = Math.min(hours * 60 + minutes + 15, 23 * 60 + 59);

  return `${String(Math.floor(minimumMinutes / 60)).padStart(2, "0")}:${String(
    minimumMinutes % 60
  ).padStart(2, "0")}`;
}

export default function AvailabilityStep({
  maxDuration,
  day,
  startTime,
  endTime,
  onMaxDurationChange,
  onDayChange,
  onStartTimeChange,
  onEndTimeChange,
  onBack,
  onFinish,
}: Props) {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!startTime || !endTime) {
      setError("Please choose start and end time.");
      return;
    }

    const [startHours, startMinutes] = startTime.split(":").map(Number);
    const [endHours, endMinutes] = endTime.split(":").map(Number);

    if (
      endHours * 60 + endMinutes - (startHours * 60 + startMinutes) <
      15
    ) {
      setError("End time must be at least 15 minutes after start time.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      await updateMaxSessionDuration(maxDuration);

      await addAvailability(
        day,
        startTime,
        endTime
      );

      await onFinish();
    } catch {
      setError("Could not finish onboarding.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h1>When are you available?</h1>

      <p>
        Add a time when you are usually available for SkillMatch sessions.
      </p>

      <form onSubmit={handleSubmit}>

        <div className="availability-field">
          <label>Maximum session duration</label>

          <select
            value={maxDuration}
            onChange={(event) =>
              onMaxDurationChange(Number(event.target.value))
            }
          >
            <option value={30}>30 minutes</option>
            <option value={60}>1 hour</option>
            <option value={90}>1.5 hours</option>
            <option value={120}>2 hours</option>
          </select>

          <small>
            Sessions can be shorter, but cannot exceed this time.
          </small>
        </div>

        <div className="availability-field">
          <label>Day</label>

          <select
            value={day}
            onChange={(event) =>
              onDayChange(event.target.value)
            }
          >
            <option value="monday">Monday</option>
            <option value="tuesday">Tuesday</option>
            <option value="wednesday">Wednesday</option>
            <option value="thursday">Thursday</option>
            <option value="friday">Friday</option>
            <option value="saturday">Saturday</option>
            <option value="sunday">Sunday</option>
          </select>
        </div>

        <div className="time-row">

          <div className="availability-field">
            <label>Start time</label>

            <input
              type="time"
              value={startTime}
              onChange={(event) =>
                onStartTimeChange(event.target.value)
              }
            />
          </div>

          <div className="availability-field">
            <label>End time</label>

            <input
              type="time"
              value={endTime}
              min={startTime ? getMinimumEndTime(startTime) : undefined}
              onChange={(event) =>
                onEndTimeChange(event.target.value)
              }
            />
          </div>

        </div>

        {error && (
          <p className="form-error">
            {error}
          </p>
        )}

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

          <button
            type="submit"
            className="onboarding-next-button"
            disabled={loading}
          >
            {loading ? "Saving..." : "Finish"}
          </button>
        </div>

      </form>
    </div>
  );
}