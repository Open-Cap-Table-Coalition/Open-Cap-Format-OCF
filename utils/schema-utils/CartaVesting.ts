import { ocfValidator } from "./OcfValidator.js";
import { applyExperimentalMode, type RawSchemaJson } from "./SchemaComposer.js";

type Fields = Record<string, unknown>;

/**
 * Exchange a Carta template or the five vesting fields of a security.
 * The caller maps unrelated issuance fields, including issue date and quantity.
 * The native records cross the boundary without any arithmetic or renaming.
 */
export function cartaVesting(schemas: RawSchemaJson[]) {
  const { checkObject } = ocfValidator(
    applyExperimentalMode(schemas, "unstable"),
    {
      ownProperties: true,
    }
  );

  function checked<T extends Fields>(record: T): T {
    const [error] = checkObject(record);
    if (error) throw new Error(`${error.at}: ${error.message}`);
    return record;
  }

  // `extra` maps each OCF addition to its default. A default that is written
  // out says no more than its absence, so nothing is lost without it.
  function extract(record: Fields, key: "template" | "vesting", extra: Fields) {
    checked(record);
    if (!Object.hasOwn(record, key)) throw new Error(`Missing /${key}`);
    for (const [name, standard] of Object.entries(extra)) {
      if (Object.hasOwn(record, name) && record[name] !== standard)
        throw new Error(`Cannot export /${name} to Carta without loss`);
    }
    return structuredClone(record[key]) as Fields;
  }

  return {
    importTemplate(id: string, template: Fields) {
      return checked({
        object_type: "VESTING_TERMS",
        id,
        template: structuredClone(template),
      });
    },
    exportTemplate(terms: Fields) {
      return extract(terms, "template", {
        acceleration_description: undefined,
        allocation_type: "CUMULATIVE_ROUND_DOWN",
        period_terms: undefined,
      });
    },
    importVesting<T extends Fields>(issuance: T, vesting: Fields) {
      if (Object.hasOwn(issuance, "vesting"))
        throw new Error("Issuance already has /vesting");
      return checked({ ...issuance, vesting: structuredClone(vesting) });
    },
    exportVesting(issuance: Fields) {
      return extract(issuance, "vesting", {
        vesting_start_event_id: undefined,
        credit_at_issuance: false,
        vestings_as_of: undefined,
      });
    },
  };
}
