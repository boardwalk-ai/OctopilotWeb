import { fetchWithUserAuthorization } from "./authenticatedFetch";

export interface StealthGPTParams {
    prompt: string;
    rephrase: boolean;
    educationLevel?: string;
    strength?: string;
    detector?: string;
}

export class HumanizerService {
    static async stealthGPT(params: StealthGPTParams): Promise<string> {
        const res = await fetchWithUserAuthorization("/api/humanize/stealthgpt", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(params),
        });

        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || `StealthGPT failed: ${res.status}`);
        }

        const data = await res.json();
        // The API returns the result in data.result
        return data.result || "";
    }
}
