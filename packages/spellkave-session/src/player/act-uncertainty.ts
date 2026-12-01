/** Missing completion evidence is neither a refusal nor proof of no effect. */
export { UNCONFIRMED_OUTCOME_MESSAGE } from "@spellkave/world-events";

export function isUnobservedActStatus(status: string): boolean {
	return (
		status === "unobservable" ||
		status === "unobserved_timeout" ||
		status === "unobserved_no_provenance"
	);
}
