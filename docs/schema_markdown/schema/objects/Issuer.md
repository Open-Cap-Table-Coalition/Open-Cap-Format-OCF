### Object - Issuer

`https://raw.githubusercontent.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/main/schema/objects/Issuer.schema.json`

**Description:** _Object describing the issuer of the cap table (the company whose cap table this is)_

**Data Type:** `OCF Object - ISSUER`

**Composed From:**

- [schema/primitives/objects/Object](../primitives/objects/Object.md)

**Properties:**

| Property                              | Type                                                                                                                                                                                                                                                                         | Description                                                                                                               | Required   |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------- |
| id                                    | `STRING`                                                                                                                                                                                                                                                                     | Identifier for the object. Not empty or only whitespace.                                                                  | `REQUIRED` |
| comments                              | [`STRING`]                                                                                                                                                                                                                                                                   | Unstructured text comments related to and stored for the object                                                           | -          |
| object_type                           | **Constant:** `ISSUER`</br>_Defined in [schema/enums/ObjectType](../enums/ObjectType.md)_                                                                                                                                                                                    | Object type field                                                                                                         | `REQUIRED` |
| legal_name                            | `STRING`                                                                                                                                                                                                                                                                     | Legal name of the issuer                                                                                                  | `REQUIRED` |
| dba                                   | `STRING`                                                                                                                                                                                                                                                                     | Doing Business As name                                                                                                    | -          |
| formation_date                        | [schema/types/Date](../types/Date.md)                                                                                                                                                                                                                                        | Date of formation                                                                                                         | `REQUIRED` |
| country_of_formation                  | [schema/types/CountryCode](../types/CountryCode.md)                                                                                                                                                                                                                          | The country where the issuer company was legally formed (ISO 3166-1 alpha-2)                                              | `REQUIRED` |
| country_subdivision_of_formation      | [schema/types/CountrySubdivisionCode](../types/CountrySubdivisionCode.md)                                                                                                                                                                                                    | The code for the state, province, or subdivision where the issuer company was legally formed                              | -          |
| country_subdivision_name_of_formation | `STRING`                                                                                                                                                                                                                                                                     | The text name of state, province, or subdivision where the issuer company was legally formed if the code is not available | -          |
| tax_ids                               | [ [schema/types/TaxID](../types/TaxID.md) ]                                                                                                                                                                                                                                  | The tax ids for this issuer company                                                                                       | -          |
| email                                 | [schema/types/Email](../types/Email.md)                                                                                                                                                                                                                                      | A work email that the issuer company can be reached at                                                                    | -          |
| phone                                 | [schema/types/Phone](../types/Phone.md)                                                                                                                                                                                                                                      | A phone number that the issuer company can be reached at                                                                  | -          |
| address                               | [schema/types/Address](../types/Address.md)                                                                                                                                                                                                                                  | The headquarters address of the issuing company                                                                           | -          |
| initial_shares_authorized             | **ONE OF the Following Types/Objs:**</br>&bull; `Enum - Authorized Shares Types`</br></br>_Description:_ Enumeration of authorized shares types</br></br>**ONE OF:** </br>&bull; NOT APPLICABLE </br>&bull; UNLIMITED</br>&bull; [schema/types/Numeric](../types/Numeric.md) | The initial number of shares authorized for this issuer                                                                   | -          |

**Rules:**

- At least one of:
    - exactly one of: `country_subdivision_of_formation` is present; `country_subdivision_name_of_formation` is present
    - `country_subdivision_of_formation` and `country_subdivision_name_of_formation` are not both present

**Source Code:** [schema/objects/Issuer](../../../../schema/objects/Issuer.schema.json)

Copyright © 2026 Open Cap Table Coalition.
