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

  function extract(
    record: Fields,
    key: "template" | "vesting",
    extra: string[]
  ) {
    checked(record);
    if (!Object.hasOwn(record, key)) throw new Error(`Missing /${key}`);
    for (const name of extra) {
      if (Object.hasOwn(record, name))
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
      return extract(terms, "template", [
        "acceleration_description",
        "allocation_type",
        "period_terms",
      ]);
    },
    importVesting<T extends Fields>(issuance: T, vesting: Fields) {
      if (Object.hasOwn(issuance, "vesting"))
        throw new Error("Issuance already has /vesting");
      return checked({ ...issuance, vesting: structuredClone(vesting) });
    },
    exportVesting(issuance: Fields) {
      return extract(issuance, "vesting", [
        "vesting_start_event_id",
        "credit_at_issuance",
        "vestings_as_of",
      ]);
    },
  };
}
