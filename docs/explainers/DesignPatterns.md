# Design Patterns

## OCF Types vs OCF Objects

You may notice this distinction in our repo organization. Both OCF Types and OCF Objects are
JSONSchema `object` types (meaning they are JSON structures), but they serve different purposes:

-   An **OCF Object** is a schema with a JSONSchema type of `object` that **MUST have a unique `id`
    field** in each instance. OCF Objects represent concrete entities in your cap table like
    stakeholders, securities, and transaction events. Examples: `Stakeholder`, `StockIssuance`,
    `VestingTerms`.

-   An **OCF Type** is meant to describe a specific data structure that **does not have a unique
    ID** and will be nested somewhere within an OCF Object. These usually have a JSONSchema type of
    `object`, but can also be JSONSchema primitives like strings or numbers with specific validation
    rules (e.g. a regex pattern). Examples: `Address`, `ConversionRight`, `VestingCondition`.

**In essence**: Objects are top-level entities with IDs; Types are reusable data structures without
IDs.

## OCF Schemas Rely Heavily on Object Composition

In order to improve code quality, reduce repetition, and provide a better developer experience, OCF
schemas rely heavily on [object composition](https://en.wikipedia.org/wiki/Object_composition).

### How Composition Works

In the
[primitives folder](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/tree/main/schema/primitives),
you'll see a folder structure that mirrors the overall `/schema` folder. Where a number of related
OCF Objects or OCF Types share properties, we create a **"primitive" object** in this primitives
folder. This primitive's path must mirror the path to the OCF Object(s) or OCF Type(s) composed from
it.

We incorporate the properties from these primitives into final OCF objects using the JSONSchema
[allOf](https://json-schema.org/understanding-json-schema/reference/combining.html) property. This
is similar to inheritance in object-oriented programming, but follows the composition pattern.

### Type Discrimination for Flavors

Where there are different **"flavors"** of a given primitive—e.g. the primitive `ConversionRight` is
composed into OCF Types like `ConvertibleConversionRight`, `StockClassConversionRight`, or
`WarrantConversionRight`—the final OCF Types/Objects must have a `type` field that holds a specific
enumerated value (e.g. `STOCK_CLASS_CONVERSION_RIGHT` for `StockClassConversionRight`).

This type discrimination avoids validation problems where two flavors must have identical property
structures but different allowable values, allowing validators to distinguish between them.

### Declaring an Object Type

Every record says what it is with `object_type`, and the tools use that name to choose the schema
the record is checked against. Every name is listed in
[`ObjectType`](../schema_markdown/schema/enums/ObjectType.md).

-   An ordinary object declares its name as a string [constant](#constant) at
    `properties.object_type`. `Document`, for example, declares `DOCUMENT`; separately, its `oneOf`
    rule requires exactly one of `path` or `uri`.
-   A renamed object accepts its old names too. The renamed schema lists them in a
    [rename enum](#rename-enum); when it is a version dispatcher, each of its versions does, and the
    dispatcher itself declares no `object_type`. Each old name keeps a
    [rename wrapper](#rename-wrapper): a schema that declares that name as a `const` and has a
    single `allOf` reference to the renamed schema. `PlanSecurityIssuance` wraps
    `EquityCompensationIssuance` this way. A file lists the renamed schema, which accepts both
    names, and a `TX_PLAN_SECURITY_ISSUANCE` record checked on its own is checked against the
    wrapper.
-   An object whose public schema accepts several shapes is a
    [version dispatcher](#version-dispatcher), and every version declares the same names.

### Composition Examples

**Here are concrete examples of how object composition works in OCF:**

1. **Conversion Triggers**: The `ConversionTrigger` OCF Types like
   `AutomaticConversionOnConditionTrigger` and `ElectiveConversionOnConditionTrigger` are all
   composed from the `ConversionTrigger` primitive. The primitive can be found at
   [/schema/primitives/types/conversion_triggers/](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/tree/main/schema/primitives/types/conversion_triggers)
   while the final OCF Types composed from this primitive can be found in
   [/schema/types/conversion_triggers/](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/tree/main/schema/types/conversion_triggers).

2. **Base Object Properties**: All OCF Objects must be composed from the
   [Object](../schema_markdown/schema/primitives/objects/Object.md) primitive, which ensures there
   is a required `id` field on all OCF Objects. This primitive can be found in
   `/schema/primitives/objects` since all objects in the `/schema/objects` folder incorporate its
   properties via `allOf`.

3. **Transaction Hierarchy**: All transaction events must have the properties listed in the
   [Transaction](../schema_markdown/schema/primitives/objects/transactions/Transaction.md)
   primitive. Then, different groups of transaction events share additional common properties
   through more specific primitives. For example, all issuances (whether of stock, plan securities,
   warrants, or convertibles) must incorporate the properties set forth in
   [Issuance](../schema_markdown/schema/primitives/objects/transactions/issuance/Issuance.md) **in
   addition to the properties in `Transaction`**.

This creates a **composition chain**: `StockIssuance` ← `Issuance` ← `SecurityTransaction` ←
`Transaction` ← `Object`

### Generating attribute events

Wrap an object with `modification` in
[generate-change-events.mjs](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF/blob/main/utils/generate-change-events.mjs)
and choose the fields its history can track.

```js
modification(schemas, "StockClass", ["name", "votes_per_share"]);
```

Run `npm run schema:gen-change-events` and commit the generated schema. For a new event, register it
in `ObjectType` and `TransactionsFile` and add a sample as for any transaction.

The wrapper takes the selected fields from the composed object, including inherited constraints and
references. The event has its own required fields so it can update one value at a time. Rules
involving other fields on the complete object still apply to the snapshot.

## Approved Patterns

OCF schemas are written from a fixed list of patterns. The list is closed: a schema may use the
patterns in this section and nothing else. A JSON Schema keyword that no pattern here uses is not
part of OCF, even though JSON Schema allows it.

Two files enforce the list, and a schema that breaks it fails CI:

-   `utils/schema-utils/SchemaPatterns.ts` checks what one schema may contain. Its `PATTERNS` list
    has one entry per pattern below.
-   `utils/schema-utils/SchemaConventions.ts` checks the rules that need more than one schema, such
    as what an `allOf` may reference.

Their tests run both against every file in `/schema`, and against what `--experimental none` and
`--experimental unstable` build from it. They also check that `/schema` still uses every pattern and
every keyword a pattern approves, and that every pattern has a section here. The `ocf` CLI applies
the same list to the schemas of registered extensions; see [Extension Schemas](#extension-schemas).

The list covers what OCF adds to JSON Schema. Whether a file is valid JSON Schema at all, such as a
`title` that is a string or a keyword that exists, is checked when CI compiles the schemas with AJV.

`npm run schema:validate-ocf-file-schemas` does both. It runs the two files above on `/schema` and
compiles every schema with AJV, so one command reports a broken pattern, a file that is not valid
JSON Schema, and a `$ref` that no schema answers.

The rules have one aim: every tool reads an approved schema the same way. The validator, the
documentation generator, the type generators and the CLI each read schemas for their own purpose,
and a shape that one of them has never met is where they start to disagree. Several rules below
exist because a tool flattens, inlines or drops schemas, and say so.

A schema that needs something else needs a Technical Working Group decision first. See
[Adding a Pattern](#adding-a-pattern), or
[Allowing Something New in an Existing Pattern](#allowing-something-new-in-an-existing-pattern) for
a smaller change such as another `format` or another keyword.

### The Patterns at a Glance

Every schema file is one of five kinds:

| Kind                                      | What it is                                              | Use it for                                          | Example                      |
| ----------------------------------------- | ------------------------------------------------------- | --------------------------------------------------- | ---------------------------- |
| [Object schema](#object-schema)           | `type: "object"` with `properties`                      | Objects, types, files and primitives                | `Stakeholder`                |
| [Enum](#enum)                             | `type: "string"` with an `enum`                         | A fixed list of allowed values                      | `StakeholderType`            |
| [String type](#string-type)               | `type: "string"` with a `pattern` or `format`           | A string with a format, such as a date or a decimal | `Date`, `Numeric`            |
| [Rename wrapper](#rename-wrapper)         | `allOf` with one `$ref`, plus the old name              | Keeping an old `object_type` valid after a rename   | `PlanSecurityIssuance`       |
| [Version dispatcher](#version-dispatcher) | The marker, plus an `anyOf` of `$ref`s to version files | Changing a record's shape across versions           | `EquityCompensationIssuance` |

An object schema is built with three more patterns:

| Pattern                                     | What it is                                                | Use it for                                       | Example                           |
| ------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------ | --------------------------------- |
| [Inheritance](#inheritance)                 | A root `allOf` of `$ref`s to primitives                   | Sharing properties between related schemas       | `StockIssuance`                   |
| [Rule](#rule)                               | A root `oneOf` or `anyOf` that requires or forbids fields | "One of these fields", and "if X then require Y" | `Document`                        |
| [Property dependency](#property-dependency) | `dependencies` mapping a property to property names       | "If this field is present, so is that one"       | `EquityCompensationIssuance` (v2) |

Each property of an object schema is one of seven kinds:

| Kind                                      | What it is                                 | Use it for                                         | Example                          |
| ----------------------------------------- | ------------------------------------------ | -------------------------------------------------- | -------------------------------- |
| [Inherited property](#inherited-property) | `{}`                                       | Listing a property a primitive already defines     | `id` on any object               |
| [Reference](#reference)                   | A `$ref`                                   | A value defined by another schema                  | `Stakeholder.name`               |
| [Value](#value)                           | `type` of `string`, `integer` or `boolean` | Free text, IDs, counts and flags                   | `Document.path`                  |
| [Constant](#constant)                     | A `const`                                  | The fixed name of a schema's type                  | `object_type` on any object      |
| [Rename enum](#rename-enum)               | An `enum` on `object_type`                 | Accepting a renamed schema's old and new names     | `EquityCompensationIssuance`     |
| [Array](#array)                           | `type: "array"` with `items`               | A list of strings or of one schema's values        | `StockIssuance.stock_legend_ids` |
| [Union](#union)                           | A `oneOf` or `anyOf` of `$ref`s            | A value that takes one of several schemas, or null | `ConversionRight`                |

### What OCF Does Not Use

These come up often. Each has an approved way to say the same thing.

| Not used                                                                | Write this instead                                                                            |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `if`, `then`, `else`                                                    | A [rule](#rule). The Technical Working Group decided against conditionals.                    |
| A `dependencies` entry whose value is a schema                          | A [property dependency](#property-dependency) that lists names, or a [rule](#rule)            |
| An object defined inside a property or inside `items`                   | Its own [object schema](#object-schema), used by [reference](#reference)                      |
| `{ "type": "object" }` or `{}` as a placeholder for "any object"        | A [reference](#reference) to the schema of what the property holds                            |
| A list of allowed values inside a property                              | Its own [enum](#enum), used by [reference](#reference)                                        |
| `type: "number"`                                                        | A [reference](#reference) to `Numeric`, a decimal string. Floating point loses precision.     |
| `type: ["string", "null"]`                                              | A nullable [union](#union)                                                                    |
| `allOf` inside a property, or with an inline schema                     | [Inheritance](#inheritance) at the schema root                                                |
| `not` on a property                                                     | A [rule](#rule), where `not` forbids fields                                                   |
| A `oneOf` or `anyOf` of whole shapes on a schema that has `properties`  | A [version dispatcher](#version-dispatcher) per record. A file is never versioned as a whole. |
| A `oneOf` or `anyOf` branch that defines a property or its `items`      | Define the property once, in the schema's own `properties`                                    |
| `definitions` or `$defs` in `/schema`                                   | One schema per file. Only an extension [bundles its schemas](#bundled-definitions).           |
| A `$ref` to a version file, such as `.../versions/Terms.v1.schema.json` | A [reference](#reference) to the dispatcher, whose `$id` stays when versions change           |
| A `$ref` to a rename wrapper                                            | A [reference](#reference) to the schema it wraps                                              |
| A version dispatcher for a type or an enum                              | Nothing: only records are versioned. See [What Is Not Versioned](#what-is-not-versioned).     |
| A property that holds a version dispatcher, alone or in a union         | A dispatcher [listed](#where-a-dispatcher-is-referenced) in an array of records               |
| An object held inside another object, or inside a type                  | A string that holds the object's `id`. Only a file schema holds objects.                      |
| A schema that refers back to itself, directly or through others         | Nothing: OCF has no recursive schemas.                                                        |
| A rule or `dependencies` on a primitive                                 | The same rule on each schema built on the primitive                                           |
| A property that widens or replaces one it inherits                      | A property that [narrows](#inheritance) it, or a new property                                 |
| `anyOf` for a property that takes one of several schemas                | `oneOf`, in a [union](#union)                                                                 |
| A string type limited only by `minLength` or `maxLength`                | A [value](#value) on the property                                                             |
| `patternProperties`, `propertyNames`, `contains`, `maxItems`, others    | Nothing: OCF has not needed them. See [Adding a Pattern](#adding-a-pattern).                  |

### Schema Kinds

Every schema file has its own `$id`, and its folder says what kind of schema it holds:

| Folder               | Holds                                                |
| -------------------- | ---------------------------------------------------- |
| `/schema/objects`    | Object schemas, rename wrappers, version dispatchers |
| `/schema/types`      | Object schemas, string types                         |
| `/schema/enums`      | Enums                                                |
| `/schema/files`      | Object schemas                                       |
| `/schema/primitives` | Object schemas                                       |

Every schema file states its `$schema`, `$id`, `title` and `description`.

-   The `$id` is the base URL followed by the file's path under `/schema`. The documentation and
    each release are laid out by `$id`, so one that differs from the path publishes the schema
    somewhere else.
-   Folder names are lower case. The file is named for the schema, starting with a capital letter
    and using only letters and digits, and ends in `.schema.json`: `StockClass.schema.json`. A
    version adds its number: `VestingTerms.v2.schema.json`. The type generators name each type after
    its file.
-   `/schema` holds nothing but schema files. The validator and the documentation generator read
    every file in it.

#### Object schema

Most schemas are object schemas: every object in `/schema/objects`, every structured type in
`/schema/types`, every file in `/schema/files`, and every primitive.

```json
{
    "type": "object",
    "allOf": [{ "$ref": ".../primitives/objects/Object.schema.json" }],
    "properties": {
        "id": {},
        "comments": {},
        "object_type": { "const": "DOCUMENT" },
        "path": { "type": "string", "description": "..." },
        "uri": { "type": "string", "description": "..." },
        "md5": { "$ref": ".../types/Md5.schema.json" }
    },
    "required": ["md5"],
    "oneOf": [{ "required": ["path"] }, { "required": ["uri"] }],
    "additionalProperties": false
}
```

-   It sets `"type": "object"` and declares `properties`. Each property is one of the
    [property kinds](#properties).
-   Besides those it may use `required`, `additionalProperties`, [inheritance](#inheritance),
    [rules](#rule), [property dependencies](#property-dependency), `x-ocf-stability` and the
    annotations `$schema`, `$id`, `title`, `description` and `$comment`. It uses nothing else.
-   A schema outside `/schema/primitives` sets `"additionalProperties": false`. A primitive never
    sets `additionalProperties`. See
    [Don't Add Additional Properties to OCF](#dont-add-additional-properties-to-ocf).
-   Give every object its own file. A property that holds an object [references](#reference) that
    file. This keeps each shape documented once, with one `$id`, and usable from anywhere.
-   A property name is lower case words joined by underscores, such as `stock_class_id`.
-   `required`, [rules](#rule) and [property dependencies](#property-dependency) name only
    properties the schema lists. A closed schema accepts no others, so a requirement on one could
    never be met.
-   In a file schema, `items` is an array of objects from `/schema/objects`. The validator and the
    CLI find a file's records there.

#### Enum

An enum is a string limited to a fixed list of values, in its own file under `/schema/enums`.

```json
{ "type": "string", "enum": ["INDIVIDUAL", "INSTITUTION"] }
```

-   It sets `"type": "string"` and lists one or more distinct strings in `enum`, none of them empty.
    It may carry `x-ocf-stability` and annotations, and nothing else.
-   Use an enum whenever a field takes one of a known set of values. Properties use it by
    [reference](#reference); a property never lists allowed values itself.

#### String type

A string type is a string with a format, in its own file under `/schema/types`. `Date` is a string
with `"format": "date"`. `Numeric` is a decimal with a `pattern`. `CountryCode` has a `pattern` and
a length.

```json
{ "type": "string", "pattern": "^[a-fA-F0-9]{32}$" }
```

-   It sets `"type": "string"` and a `pattern` or a `format`, and may add `minLength` and
    `maxLength`. The formats in use are `date`, `date-time` and `email`.
-   The pattern or format is what makes it a string type: the documentation tells it from free text
    that way. A string limited only in length is a [value](#value) on the property that holds it.
-   Use a string type when the same format appears in more than one place, so every use validates
    the same way. A format used once can sit on the property as a [value](#value).

#### Rename wrapper

A rename wrapper keeps an old `object_type` name valid after an object's schema is renamed.

```json
{
    "title": "Object - Plan Security Issuance",
    "allOf": [{ "$ref": ".../issuance/EquityCompensationIssuance.schema.json" }],
    "properties": { "object_type": { "const": "TX_PLAN_SECURITY_ISSUANCE" } }
}
```

-   It has one `allOf` entry, a bare `$ref` to the renamed schema, which is an object schema or a
    version dispatcher. It has no `type`.
-   Its only property is the old name, as a `const`. It adds nothing else besides annotations.
-   Only an object is renamed this way: the tools recognize a wrapper by its `object_type`. No file
    has been renamed, and renaming one needs the tools to recognize a `file_type` wrapper first; see
    [Adding a Pattern](#adding-a-pattern).
-   One wrapper keeps each old name. Nothing references a wrapper: a file lists the renamed schema,
    which accepts both names.
-   The renamed schema accepts both names with a [rename enum](#rename-enum). When the renamed
    schema is a version dispatcher, every version does.
-   Use it only for a rename. It is an alias: one shape under two names. To change a shape, use a
    [version dispatcher](#version-dispatcher). See
    [Renaming a Schema in the Public API](../development/versioning.md#renaming-a-schema-in-the-public-api).

#### Version dispatcher

A version dispatcher lets a record's shape change across versions while its public `$id` stays the
same. A record is an object schema that declares `object_type`. Nothing else is versioned.
[The dispatcher section below](#evolving-an-objects-shape-the-versionwrapper-dispatcher) explains
how it works, how tooling treats it, and [the three places](#where-a-dispatcher-is-referenced) a
dispatcher is referenced.

```json
{
    "x-ocf-version-dispatcher": true,
    "anyOf": [
        { "$ref": ".../issuance/versions/EquityCompensationIssuance.v1.schema.json" },
        { "$ref": ".../issuance/versions/EquityCompensationIssuance.v2.schema.json" }
    ]
}
```

-   It sets `"x-ocf-version-dispatcher": true` and has only `anyOf` besides annotations. It has no
    `properties`, `type` or `additionalProperties` of its own.
-   It lives in `/schema/objects`. Each `anyOf` entry is a bare `$ref` to
    `versions/<Name>.vN.schema.json` in the dispatcher's own folder, where `<Name>` is the
    dispatcher's file name. Exactly one dispatcher lists each version file, once.
-   Every version is a record: an object schema that declares `object_type`. A version is never an
    enum, a string type, a type without `object_type`, a rename wrapper or another dispatcher.
-   The versions of a dispatcher declare the same `object_type` names.
-   A dispatcher is referenced in three places, and no others: as the `items` of an array of
    records, as one of a union of records there, and by a [rename wrapper](#rename-wrapper). No
    property holds one. See [Where a Dispatcher Is Referenced](#where-a-dispatcher-is-referenced).
-   Only the dispatcher references its version files. Every other schema references the dispatcher.
    `--experimental none` and `unstable` each keep one version under the dispatcher's `$id` and
    remove the version files, so a `$ref` to one would point at nothing.
-   A `oneOf` or `anyOf` of `$ref`s at the root of a schema is a version dispatcher, and must carry
    the marker. An object schema cannot hold one: a schema with `properties` of its own does not
    choose between whole shapes.
-   Version one record at a time. A file schema, or any schema that holds an array of records, is
    not versioned as a whole: a reader finds the array in the schema's own `properties`, and would
    not find it inside a version. Give the record a dispatcher and list the dispatcher in the
    array's `items`.

### Composing an Object Schema

#### Inheritance

An object schema inherits the properties and `required` fields of primitives through `allOf`. See
[How Composition Works](#how-composition-works).

```json
"allOf": [
    { "$ref": ".../primitives/objects/Object.schema.json" },
    { "$ref": ".../primitives/objects/transactions/Transaction.schema.json" }
]
```

-   `allOf` appears only at the root of a schema, and every entry is a bare `{ "$ref": "..." }`.
-   An object schema's entries reference primitives only. The one other use of `allOf` is a
    [rename wrapper](#rename-wrapper).
-   A closed schema lists every property it inherits, as an
    [inherited property](#inherited-property). draft-07's `additionalProperties: false` only sees a
    schema's own `properties`, so an unlisted inherited property would be rejected.
-   Use it when several schemas share fields. Put the shared fields in a primitive whose path
    mirrors the schemas built from it.
-   A schema may narrow a property it inherits, in one of three ways: a [constant](#constant) or a
    [rename enum](#rename-enum) that names values of the enum the primitive references, or a
    [union](#union) of some of the schemas the primitive's union lists. It never widens or replaces
    one. `allOf` applies the primitive's definition as well, so a wider one accepts nothing more,
    and the tools that flatten a schema would each settle the clash differently. Adding a `default`,
    or `"deprecated": true`, where the [property](#properties) may carry one is not a change:
    neither allows anything new.
-   Two primitives never define the same property differently, not even with different defaults, for
    the same reason.
-   A primitive holds properties and `required` fields only. A [rule](#rule) or a
    [property dependency](#property-dependency) goes on each schema built on it: the tools that
    flatten a schema copy a primitive's properties and required fields, and nothing else.
-   No schema inherits from itself, directly or through other primitives.

#### Rule

A rule says which fields an instance must or must not have, sometimes depending on another field's
value. It is a `oneOf` or `anyOf` at the root of an object schema. Branches of a `oneOf` must be
distinct, whatever order they name fields in: a value matching a repeated branch would match more
than one.

```json
"oneOf": [
    { "properties": { "valuation_type": { "const": "CAP" } }, "required": ["valuation_amount"] },
    { "properties": { "valuation_type": { "const": "FIXED" } }, "required": ["valuation_amount"] },
    { "properties": { "valuation_type": { "const": "ACTUAL" } } }
]
```

A rule never defines a property or changes a type: the schema's own `properties` do that. Its
branches use only:

-   `required`, to require fields;
-   `not` containing only `required`, to forbid fields;
-   `properties` whose values are a single string or boolean `const`, to select the instances the
    branch applies to;
-   a nested `oneOf` or `anyOf` of such branches;
-   `$comment`.

Every branch requires, forbids or selects something. A branch containing only an empty `required`
list, an empty `properties` object, or annotations matches every record. In a `oneOf`, it accepts
records matching none of the other branches and rejects those matching any other branch; in an
`anyOf`, it makes the rule always hold.

A branch selects on a boolean property, or on a property that [references](#reference) an enum, and
names one of that enum's values. A value the enum lacks would make a branch no record can take.
Every property a rule names is one the schema lists.

Rules cover two needs:

-   **Field presence.** `Document` requires `path` or `uri` with a `oneOf` of two `required` lists.
    `StockPlan` accepts `stock_class_id` or `stock_class_ids` but not both, using `not` in each
    branch; see
    [Renaming a Required Property](../development/versioning.md#renaming-a-required-property).
-   **Conditional requirements.** `ValuationBasedConversionMechanism`, above, requires
    `valuation_amount` when `valuation_type` is `CAP` or `FIXED`. Each branch selects a value with
    `const` and lists what that value requires. This is how OCF writes "if X, then require Y".

Use `oneOf` when exactly one branch may hold, and `anyOf` when several may. `not` appears only
inside rules.

#### Property dependency

`dependencies` maps a property to the properties it requires, as a list of names.

```json
"dependencies": { "vesting_template_id": ["vesting_start_date"] }
```

-   Use it when the presence of one field requires another, whatever its value. Version 2 of Equity
    Compensation Issuance requires `vesting_start_date` whenever `vesting_template_id` is present.
-   When the requirement depends on a field's value, write a [rule](#rule).
-   A dependency whose value is a schema is a conditional, which OCF does not use.

### Properties

A property may carry the annotations `title`, `description` and `$comment`. A
[reference](#reference) or a [value](#value) may also carry `default`, and a value may carry
`"deprecated": true`.

#### Inherited property

`{}` lists a property that a primitive defines, without changing it.

```json
"properties": { "id": {}, "comments": {}, "object_type": { "const": "STAKEHOLDER" } }
```

-   A closed schema must list every inherited property, because `additionalProperties: false` does
    not see properties that arrive through `allOf`. See
    [What's with the empty properties](#whats-with-the-empty-properties-eg-in-your-schemas).
-   Use `{}` only for a property the schema inherits. On any other property it would accept
    anything, so say what the property holds.

#### Reference

A reference is a property whose value another schema defines.

```json
"name": { "description": "Name for the stakeholder", "$ref": ".../types/Name.schema.json" }
```

-   It has a `$ref` and, optionally, annotations and a `default`. It adds no constraints of its own:
    draft-07 ignores keywords beside `$ref`.
-   Every `$ref` names a schema in `/schema` by its full `$id`. A property, an array's `items` and a
    union reference types and enums. They never reference:
    -   a primitive, which is open and only [inherited](#inheritance) from;
    -   a version file, which only its [dispatcher](#version-dispatcher) lists;
    -   a version dispatcher, unless it is an array's `items` or one of the union there: a property
        never holds one;
    -   a [rename wrapper](#rename-wrapper) or a file schema;
    -   an object, unless the schema is a file schema. Objects point to each other by `id`, as
        [OCF Types vs OCF Objects](#ocf-types-vs-ocf-objects) describes.
-   No schema refers back to itself, directly or through the schemas it references. A tool that
    inlines references would never finish.
-   A `default` on a reference is one of the values of the enum it references.
-   This is the usual way to give a property an object, an enum, a date, a decimal or any other
    shared type.

#### Value

A value is a string, an integer or a boolean defined on the property itself.

```json
"path": { "type": "string", "description": "Relative file path to the document" },
"length": { "type": "integer", "minimum": 0 },
"early_exercisable": { "type": "boolean" }
```

-   A string may use `minLength`, `maxLength`, `pattern` and `format`. An integer may use `minimum`.
    A boolean takes no constraints.
-   A `default` has the value's own type. `deprecated` is `true`, never the string `"true"`.
-   Use a value for free text, identifiers, counts and flags.
-   Use a [reference](#reference) for anything with a shared meaning. A date references `Date`. A
    decimal quantity or price references `Numeric`, never `"type": "number"`. A field with a fixed
    list of values references an [enum](#enum).

#### Constant

A constant fixes a property to one string.

```json
"object_type": { "const": "TX_STOCK_ISSUANCE" }
```

-   Use it for the name that identifies a schema: `object_type` on an object, `file_type` on a file,
    and `type` on the flavors of a type (see
    [Type Discrimination for Flavors](#type-discrimination-for-flavors)). The manifest also fixes
    `ocf_version` this way.
-   It holds a string that is not empty, and nothing else besides annotations. The rules for
    `object_type` and `file_type` are under [Naming Objects and Files](#naming-objects-and-files).

#### Rename enum

A rename enum is an `enum` on `object_type` that accepts a renamed schema's current name and its old
ones.

```json
"object_type": { "enum": ["TX_PLAN_SECURITY_ISSUANCE", "TX_EQUITY_COMPENSATION_ISSUANCE"] }
```

-   It lists the schema's current name and the old names its [rename wrappers](#rename-wrapper)
    declare, and nothing else. It always has two or more names.
-   Use it only on a renamed schema. A schema with one name uses a [constant](#constant). A property
    never uses `enum` to list allowed values; that is an [enum](#enum) schema.

#### Array

An array is a list whose items are all the same kind.

```json
"issuance_ids": { "type": "array", "minItems": 1, "items": { "type": "string" } },
"tax_ids": { "type": "array", "items": { "$ref": ".../types/TaxID.schema.json" } }
```

-   It sets `"type": "array"` and declares `items`. `items` is `{ "type": "string" }`, a bare
    `$ref`, or a [union](#union) of `$ref`s.
-   It may use `minItems` and `uniqueItems: true`, and nothing else besides annotations.
-   Declare an array in the schema's own `properties`, with its `items`, exactly once. The file
    schemas hold their records this way, and tools find those records by reading `properties`.
-   `items` never defines an object inline, and is never left open as `{}` or
    `{ "type": "object" }`.

#### Union

A union is a value that matches one of several schemas.

```json
"expiration_date": { "oneOf": [{ "type": "null" }, { "$ref": ".../types/Date.schema.json" }] }
```

-   It is a `oneOf` or `anyOf` whose branches are bare `$ref`s, each schema listed once. It appears
    as a property or as an array's `items`.
-   A property uses `oneOf`: it holds one value, which is exactly one of the schemas. An array's
    `items` may use either.
-   In a property, a branch `{ "type": "null" }` makes the union nullable, as in
    `EquityCompensationIssuance`'s `expiration_date`. List it at most once.
-   Use it when a field takes one of several shapes, such as `ConversionRight`'s
    `conversion_mechanism`, or when an array mixes records, as `TransactionsFile`'s `items` does.
-   Most unions use `oneOf`. In an array's `items`, use `anyOf` when an item may match more than one
    branch, as the `WarrantIssuance` `exercise_triggers` and `ConvertibleIssuance`
    `conversion_triggers` lists do.
-   A union chooses between whole schemas. To require or forbid fields within one schema, write a
    [rule](#rule).

### Naming Objects and Files

`object_type` identifies an object, and `file_type` a file. These rules keep each name tied to one
schema:

-   Every schema in `/schema/objects` declares `properties.object_type`, except a version
    dispatcher, whose versions declare it. Every schema in `/schema/files` declares
    `properties.file_type`. No other schema declares either.
-   A declaration is a [constant](#constant) or a [rename enum](#rename-enum), never both. It uses
    only names listed in `ObjectType.schema.json` or `FileType.schema.json`, and every name in those
    two enums is declared by some schema.
-   Each name belongs to one schema. Several schemas declare the same name only when they are the
    versions of one dispatcher, or a rename wrapper and the schema it wraps.

On an `ObjectReference`, `object_type` names the type of the object that `object_id` identifies.

### Extension Schemas

An extension's schema follows the same patterns as `/schema`, so a record means the same thing
wherever it is defined and every tool reads it the same way. `ocf validate --include-extensions`
checks the schema of each extension a package declares against this list, before it reads any of the
package's extension files.
[OCIP-0001](https://github.com/Open-Cap-Table-Coalition/OCF-Extensions-DRAFT/blob/main/OCIP/proposals/0001-ocf-extension-architecture.md)
governs extensions; this section covers only how their schemas are written.

An extension differs from `/schema` in one way: it publishes a single file. Two patterns exist for
that, and only an extension's schema uses them. The rules about `/schema`'s folders, file names and
file headers do not apply to it. Every other rule does, including the ones about what a `$ref` may
point to:

-   An extension holds core types and enums, and inherits from core primitives. It points to a core
    object with an `ObjectReference`, and never holds one.
-   It references a versioned core schema by its dispatcher's `$id`, never by a version file.
-   A record built on the core `Object` primitive declares its own `object_type` name. The CLI
    validates extension payloads against an `ObjectType` enum that also lists the names the
    package's extensions declare, so that name counts as a value of the enum.

#### Bundled definitions

An extension keeps all of its schemas in one file. The root schema describes the payload, and
`definitions` at the root holds the rest, one schema per entry.

```json
{
    "$id": ".../profiles/ocf.transfer-reason/1.0.0/schema.json",
    "type": "object",
    "properties": {
        "transfer_reasons": { "type": "array", "items": { "$ref": "#/definitions/TransferReason" } }
    },
    "required": ["transfer_reasons"],
    "additionalProperties": false,
    "definitions": {
        "TransferReason": {
            "type": "object",
            "properties": {
                "id": { "type": "string" },
                "reason": { "$ref": "#/definitions/Reason" }
            },
            "required": ["id", "reason"],
            "additionalProperties": false
        },
        "Reason": { "type": "string", "enum": ["SALE", "GIFT"] }
    }
}
```

-   Each entry of `definitions` is what a file is in `/schema`: an [object schema](#object-schema),
    an [enum](#enum), a [string type](#string-type), a [rename wrapper](#rename-wrapper) or a
    [version dispatcher](#version-dispatcher). The same rules apply to it. An entry has no `$id` or
    `$schema`, and no `definitions` of its own.
-   A `$ref` names an entry as `#/definitions/<Name>`, or a schema of `/schema` by its `$id`. An
    entry's name uses only letters, digits, underscores, hyphens and full stops, so it reads the
    same in a JSON pointer and in a URL.
-   Every object schema in an extension is closed. It may [inherit](#inheritance) from the
    primitives of `/schema`, such as `Object`.
-   The root schema is an object schema, or a version dispatcher over one record. Use `definitions`
    wherever `/schema` would use another file: for each record, each enum, and each version of a
    record.

#### Narrowed reference

A narrowed reference is an `ObjectReference` that says which type of object it points to.

```json
"target": {
    "allOf": [
        { "$ref": ".../types/ObjectReference.schema.json" },
        {
            "type": "object",
            "properties": { "object_type": { "const": "TX_STOCK_TRANSFER" } },
            "required": ["object_type"]
        }
    ]
}
```

-   It is an `allOf` of exactly two entries: a `$ref` to `ObjectReference`, and a schema that fixes
    `object_type` to one name with `const`. The second entry may also carry `"type": "object"` and
    `"required": ["object_type"]`, and nothing else.
-   It appears as a property or as an array's `items`.
-   Use it when a field must point at one type of object. Naming the type this way is how a schema
    declares that it depends on the extension that defines the type. Leave the reference as a plain
    `$ref` to `ObjectReference` when it may point at any object.
-   This is the only way to narrow a reference. `/schema` does not narrow references, so it does not
    use this pattern.

### Adding a Pattern

The list is meant to change rarely. A new pattern affects every tool that reads OCF schemas: the
validator, the documentation generator, the type generators and the CLI each have to understand it.

1.  Check [What OCF Does Not Use](#what-ocf-does-not-use). Most needs already have an approved form.
2.  If none fits, raise it with the Technical Working Group, with the schema that needs it.
3.  Once approved, add the pattern to `PATTERNS` in `utils/schema-utils/SchemaPatterns.ts`, teach
    the checker where it may appear, and add a section here with the same title. The tests fail
    until all three agree, and until a schema in `/schema` uses the pattern.

A pattern that only an extension's schema may use goes in `BUNDLE_PATTERNS` instead, with its
section under [Extension Schemas](#extension-schemas). No schema in `/schema` uses those, so add a
test of the pattern to `SchemaPatterns.test.ts`, and of what a tool reads from it to
`ExtensionSchema.test.ts`. `ExtensionSchema.ts` is the one reader of an extension's schema: the CLI
uses it, and so can any tool that gates a registry.

### Allowing Something New in an Existing Pattern

Most changes are smaller than a new pattern: one more `format`, or one more keyword that a schema or
a property may carry. The checker reports any keyword it does not know, so a schema that uses
something new fails until the checker lists it. A message such as
`a string type does not use contentEncoding; it uses …` means this section applies.

Each pattern's keywords sit in one table in `utils/schema-utils/SchemaPatterns.ts`. Each entry of a
table names a keyword and the check its value must pass.

| To allow                                                                    | Add it to                                                                                                    | Then describe it under                                                          |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| Another string `format`                                                     | `FORMATS`                                                                                                    | [String type](#string-type)                                                     |
| Another constraint on a string, on a string type or a value                 | `STRINGS`                                                                                                    | [String type](#string-type) and [Value](#value)                                 |
| Another keyword on one kind of property, such as a constraint on an integer | The table for that kind in `property()`                                                                      | That property's section                                                         |
| Another annotation, on every property and at the root of every schema       | `NOTES`                                                                                                      | [Properties](#properties), and each section under [Schema Kinds](#schema-kinds) |
| Another keyword at the root of every schema, and nowhere else               | `HEADER`                                                                                                     | Each section under [Schema Kinds](#schema-kinds)                                |
| Another keyword of OCF's own, such as `x-ocf-stability`                     | `ANNOTATION_KEYWORDS` in `utils/schema-utils/SchemaComposer.ts`, and the table where it may appear           | [Annotation Keywords](#annotation-keywords)                                     |
| Another keyword at the root of one kind of schema                           | The table for that kind: `object()`, `wrapper()`, `dispatcher()`, or the enum or string type in `schemaAt()` | That kind's section                                                             |
| Another keyword in a [rule](#rule) branch                                   | The table in `ruleBranch()`                                                                                  | [Rule](#rule)                                                                   |
| Another kind of schema in a folder of `/schema`                             | `FOLDER_KINDS` in `utils/schema-utils/SchemaConventions.ts`                                                  | The folder table under [Schema Kinds](#schema-kinds)                            |

For example, to approve `"format": "uri"`:

1.  Raise it with the Technical Working Group, as for a new pattern. A keyword that changes which
    data is valid changes the standard, however small the code change.
2.  Add `"uri"` to `FORMATS`. Where the table needs a new entry instead, give the keyword the
    narrowest check that fits, as `minItems: integerFrom(1)` does, rather than accepting any value.
3.  Make sure the other tools understand it. Both validators (`utils/validate.mjs` and
    `packages/cli`) load their formats from `ajv-formats`, so a format that package does not supply
    must be registered in both, or it is not enforced. A keyword that changes a property's type
    needs the documentation and type generators to read it too.
4.  Add `uri` to the formats listed under [String type](#string-type), and use it in the schema that
    needs it. The tests fail while a format in `FORMATS` is missing from that list or unused in
    `/schema`. For any other keyword, add a test to `SchemaPatterns.test.ts` that the keyword is
    accepted where you allowed it, alongside the tests that break each pattern one way at a time.
    The tests also fail while an approved keyword is neither used in `/schema` nor named in the
    `UNUSED` list in that file, which holds the few approved on purpose before any schema uses them.

Only add what a schema in `/schema` is about to use. The same test that requires every format to be
in use is the reason to remove one when its last use goes.

## What's with the empty properties (e.g. `{}`) in your schemas?

You'll notice that _required_ OCF type and object properties that are incorporated via
[object composition](#ocf-schemas-rely-heavily-on-object-composition) have empty objects as their
schema values in the final OCF object schemas (i.e. `"id": {}`).

### Why This Pattern Exists

This is due to how JSONSchema validators interact with the `required` property. If validators don't
find a required property listed in an object schema—even if it's defined in one of the primitives
the object is composed from via `allOf`—most (all?) JSONSchema validators will throw an error.

As a result, we need to **list** required, inherited properties in the final OCF object schemas.
However, they don't need to be **redefined**, so we assign these repeat properties a value of `{}`.
JSONSchema validators _can_ import the property details via `allOf`.

### How Documentation Handles This

Our documentation generator looks back to the full details of the property from the inherited
primitives, and the generated documentation shows the complete property details inherited from the
composition chain.

**Unless you're developing OCF schemas**, these implementation details probably won't matter to you,
and you can rely on our documentation for definitive information about the necessary properties and
all details thereof.

## Don't Add Additional Properties to OCF

You may notice that primitive schemas do not prevent the inclusion of additional properties, whereas
all final OCF Types and OCF Objects that are JSONSchema `object` types have
`"additionalProperties": false` to prevent the inclusion of additional properties.

### Why Primitives Allow Additional Properties

This is because primitives are not meant for direct use by consumers of the OCF standard. As we
build more complex objects from primitives, we need to allow the primitive to accept the additional
properties required by the final OCF Objects and Types, or else you'd get validation errors during
composition.

### Why Final Objects Don't

We do not want the OCF Types and OCF Objects that are meant for use by the community to have
additional properties. This prevents situations where third-party implementers add custom or
undocumented fields and types, which could cause:

-   **Unanticipated compatibility issues** when sharing cap tables between systems
-   **Name collisions with future versions of OCF**, if a popular implementation uses a custom
    property name that we later want to add to the official standard
-   **Loss of interoperability**, which is the core goal of OCF

If you need to store additional metadata, use the `comments` field available on all OCF Objects, or
maintain a separate mapping table in your system that links OCF object IDs to your custom data.

## Evolving an Object's Shape: the VersionWrapper Dispatcher

OCF already has a **Compatibility Wrapper** (see, e.g.,
[PlanSecurityIssuance](../schema_markdown/schema/objects/transactions/issuance/PlanSecurityIssuance.md)),
but that pattern is an _aliasing_ trick — one data shape exposed under multiple `object_type` names.
It does not help when the underlying **data shape itself** needs to change across a breaking
version.

The **VersionWrapper** (a "versioned dispatcher") is the shape-changing analogue:

-   The stable, public `$id` lives on a thin **dispatcher** schema whose body is an `anyOf` of
    `$ref`s to concrete, versioned shapes — and nothing else (no `properties` of its own, no
    `additionalProperties`). It carries the marker `"x-ocf-version-dispatcher": true` so tooling
    identifies it as a dispatcher **structurally**, independent of how its version files are named.
-   Each versioned shape lives in its own file under a `versions/` subfolder, following the `.v#`
    filename convention (`EquityCompensationIssuance.v1.schema.json`,
    `EquityCompensationIssuance.v2.schema.json`), with its own `$id`. `v1` is the current shape,
    unchanged.
-   Consumers that already reference the public `$id` change nothing and transparently accept every
    listed shape during the transition window.
-   Cutover at a major version is a one-line edit: drop the retiring `$ref` from the dispatcher's
    `anyOf` and remove the stale version file.

```json
{
    "$schema": "http://json-schema.org/draft-07/schema",
    "$id": ".../issuance/EquityCompensationIssuance.schema.json",
    "x-ocf-version-dispatcher": true,
    "anyOf": [
        { "$ref": ".../issuance/versions/EquityCompensationIssuance.v1.schema.json" },
        { "$ref": ".../issuance/versions/EquityCompensationIssuance.v2.schema.json" }
    ]
}
```

A few rules make this work with draft-07:

1.  Use `anyOf`, **not** `oneOf` — during the overlap window a document will often satisfy more than
    one shape, and `oneOf` would reject it for matching more than one branch.
2.  draft-07's `additionalProperties: false` does not see properties pulled in through
    `$ref`/`allOf`, so each versioned shape lists all of its properties in its own `properties`
    (inherited ones as `{}`) and sets `additionalProperties: false`. Like any OCF object, a version
    can compose primitives through `allOf`, which supplies their `required` fields. The dispatcher
    itself must **not** set `additionalProperties`.
3.  Mark the dispatcher with `"x-ocf-version-dispatcher": true`. This is the authoritative signal
    every tool (validator, doc generator, TypeScript codegen) uses to recognize a dispatcher, so the
    convention can't be silently broken by renaming a version file out of the `.v#` pattern. The
    tools also recognize an unmarked dispatcher when **every** `anyOf` target follows the `.v#`
    filename convention, but every dispatcher in `/schema` must set the marker, and the
    [approved patterns](#approved-patterns) test enforces it.
4.  Tooling that walks schemas (the validator, the doc generator, the type codegen) follows the
    dispatcher's `anyOf` down to the versioned shapes. For a top-level **object** dispatcher, the
    validator maps every versioned shape's `object_type` to the dispatcher's public `$id` (so
    validating an item against that `object_type` accepts any active version), the doc generator
    folds the versions into one page at the public `$id`, and the codegen emits the public `$id` as
    a `V1 | V2 | …` union — keeping the versioned shapes off the public surface as separate types.

### Where a Dispatcher Is Referenced

OCF versions records, and only records. There is one kind of dispatcher, and three places a schema
references one. Each has a name, and each is in use in `/schema`. The
[approved patterns](#approved-patterns) test rejects every other use.

| Name                   | What it is                                                                         | In `/schema`                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Record dispatcher**  | The dispatcher itself, in `/schema/objects`. Every version declares `object_type`. | `VestingTerms`, `EquityCompensationIssuance`, `VestingEvent`, `VestingStart`          |
| **Listed dispatcher**  | The dispatcher is the `items` of an array of records.                              | `VestingTermsFile` lists `VestingTerms`                                               |
| **Union member**       | The dispatcher is one of the `oneOf` of records in an array's `items`.             | `TransactionsFile` lists `EquityCompensationIssuance`, `VestingStart`, `VestingEvent` |
| **Renamed dispatcher** | A [rename wrapper](#rename-wrapper) wraps the dispatcher, to keep an old name.     | `PlanSecurityIssuance` wraps `EquityCompensationIssuance`                             |

**Record dispatcher.** The versions sit in `versions/`, beside the dispatcher, and each is a whole
record:

```json
{
    "$id": ".../objects/VestingTerms.schema.json",
    "x-ocf-version-dispatcher": true,
    "anyOf": [
        { "$ref": ".../objects/versions/VestingTerms.v1.schema.json" },
        { "$ref": ".../objects/versions/VestingTerms.v2.schema.json" }
    ]
}
```

**Listed dispatcher.** A file whose records are all of one kind names the dispatcher as its array's
`items`:

```json
"items": {
    "type": "array",
    "items": { "$ref": ".../objects/VestingTerms.schema.json" }
}
```

**Union member.** A file that holds several kinds of record lists the dispatcher among them:

```json
"items": {
    "type": "array",
    "items": {
        "oneOf": [
            { "$ref": ".../issuance/StockIssuance.schema.json" },
            { "$ref": ".../issuance/EquityCompensationIssuance.schema.json" },
            { "$ref": ".../vesting/VestingEvent.schema.json" }
        ]
    }
}
```

**Renamed dispatcher.** A rename wrapper keeps an old `object_type` valid for a record that is also
versioned. Every version accepts both names with a [rename enum](#rename-enum):

```json
{
    "title": "Object - Plan Security Issuance",
    "allOf": [{ "$ref": ".../issuance/EquityCompensationIssuance.schema.json" }],
    "properties": { "object_type": { "const": "TX_PLAN_SECURITY_ISSUANCE" } }
}
```

### What Is Not Versioned

These are not approved. None was ever used in `/schema`.

| Name                  | What it would be                                                       | Reported as                                                                  |
| --------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| **Type dispatcher**   | A dispatcher in `/schema/types`, whose versions are types              | `types/ holds object schemas, string types; this is a version dispatcher`    |
| **Enum dispatcher**   | A dispatcher in `/schema/enums`, whose versions are enums              | `enums/ holds enums; this is a version dispatcher`                           |
| **Held dispatcher**   | A property that references a dispatcher, alone or in a [union](#union) | `… is a version dispatcher, which versions a record; list it in the items …` |
| **Nested dispatcher** | A dispatcher that lists another dispatcher or a rename wrapper         | `… is not a record; a version is an object schema that declares object_type` |

**Withdrawn: dispatchers at any level.** Earlier versions of this page said a dispatcher worked "at
any level", so that a type or an enum could be versioned and a property could point at its
dispatcher. That is withdrawn. No schema in `/schema` ever did it, and it had a cost: a schema may
only [narrow](#inheritance) a property it inherits, and checking that through a dispatcher meant
comparing every version of every kind of schema a dispatcher could list. With a dispatcher kept to
records, no property holds one and that comparison never looks inside one.

The tools are unchanged: the validator and the documentation generator still follow a dispatcher
wherever a `$ref` reaches one. The approved-patterns check is what keeps a dispatcher to records.

To version a type or an enum, raise it with the Technical Working Group with the schema that needs
it, as for [a new pattern](#adding-a-pattern). Approving it means allowing the kind in its folder
(`FOLDER_KINDS`), allowing the version kind and the place it is referenced (both in
`utils/schema-utils/SchemaConventions.ts`), saying how an inherited property that holds one is
narrowed, and adding a schema in `/schema` that uses it.

## Annotation Keywords

OCF adds two keywords of its own to JSON Schema. Both start with `x-ocf-`. Each describes a schema
and adds no constraint of its own, so a schema accepts the same data with or without them.

| Keyword                    | Value                                                            | Meaning                                                                         |
| -------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `x-ocf-stability`          | `stable`, `beta`, `alpha`, `planned_deprecation` or `deprecated` | How final a schema is. See [Stability Flags](#stability-flags-x-ocf-stability). |
| `x-ocf-version-dispatcher` | `true`                                                           | Marks a [version dispatcher](#version-dispatcher).                              |

`title`, `description` and `$comment` are annotations too, but Ajv knows them. These two it does
not, and in strict mode, its default, it refuses a schema that uses an unknown keyword:
`strict mode: unknown keyword: "x-ocf-stability"`. `ANNOTATION_KEYWORDS` in
`utils/schema-utils/SchemaComposer.ts` lists both, each with the kind of value Ajv accepts. `ocfAjv`
in `utils/schema-utils/OcfValidator.ts`, which `utils/validate.mjs` uses, and the CLI register that
list, so the two validators accept the same keywords and both reject a value of the wrong kind, such
as `"x-ocf-stability": "shaky"` or `"x-ocf-version-dispatcher": "yes"`, when the schema is compiled.
Ajv checks only that the marker is a boolean. That it is `true` is the rule of the
[version dispatcher](#version-dispatcher) pattern, which the approved-patterns check applies. That
check runs only in `validate-ocf-schema`, not in the CLI.

Another tool that compiles OCF schemas with Ajv registers them too.
`ajv.addKeyword("x-ocf-stability")` and `ajv.addKeyword("x-ocf-version-dispatcher")` are enough to
get past the error, though a keyword registered by name alone has its value left unchecked.

A new keyword of this kind is a new pattern:
[raise it with the Technical Working Group](#adding-a-pattern), allow it in the checker as
[Allowing Something New in an Existing Pattern](#allowing-something-new-in-an-existing-pattern)
describes, and add its definition to `ANNOTATION_KEYWORDS`. Without that last step the checker
accepts the keyword and the validator reports each schema that uses it as one that does not compile.

## Stability Flags (`x-ocf-stability`)

A schema — or a single versioned shape — can be flagged as pre-release or on its way out with the
structured **`x-ocf-stability`** keyword. This is a first-class JSON-Schema annotation keyword (not
a `$comment` convention), so tooling reads it reliably and consumers can opt in or out of
pre-release shapes:

| Value                 | Meaning                                                                                                                                                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `stable`              | Supported; the current recommended shape. This is the **default** when the flag is absent.                                                                                                                                                                               |
| `beta`                | Feature-complete but still subject to change before it is marked stable.                                                                                                                                                                                                 |
| `alpha`               | Pre-release; the shape is **not final** and may change or be withdrawn.                                                                                                                                                                                                  |
| `planned_deprecation` | Still part of the current stable surface, but has no place in the shape OCF is moving toward. Unlike `deprecated`, it is dropped from the `--experimental unstable` preview, together with references to it. Use it for a superseded shape and the schemas only it uses. |
| `deprecated`          | On its way out; retained for compatibility and scheduled for removal at a future major version.                                                                                                                                                                          |

Flag a schema together with everything that depends on it. `--experimental none` leaves out `alpha`
and `beta` schemas, and `--experimental unstable` leaves out `planned_deprecation` ones. A schema
that stays in a build cannot inherit from or hold one that the build leaves out. It may list one
among others in a [union](#union), which the build then shortens. A rename wrapper carries no flag
of its own and is left out with the object it wraps. The tests build both sets and check each
against the [approved patterns](#approved-patterns), so a flag that strands a schema fails CI.

This pairs with the dispatcher: stability lives on the version files, and the dispatcher just lists
them. A new shape can ship as `alpha` while the prior shape stays `stable`, so the dispatcher can
advertise the upcoming shape without anyone treating it as final.

### How Documentation Handles Versioned Schemas

The documentation generator detects a dispatcher and produces a **single** markdown page at the
parent (public `$id`) level, folding every versioned shape in as its own section rather than
scattering them across disconnected per-file pages. Each section is labeled with its stability badge
and ordered `stable` → `beta` → `alpha` → `deprecated`, so a reader can tell at a glance which shape
is current, which is not final, and which is on the way out. This works for object, type, and enum
dispatchers alike — each version section renders the body appropriate to its kind (an object/type
property table, or an enum's value list).

## Choosing Which Versions Ship: the `--experimental` Flag

The dispatcher carries every active versioned shape, but most consumers only want **one**. The
`--experimental` flag tells the toolchain — the schema composer (`schema:compose`), the TypeScript
codegen (`schema:gen-types`), and the documentation generator (`docs:generate`) — how to resolve a
dispatcher. All three accept the same flag and resolve dispatchers identically, so the composed
schemas, the generated types, and the docs always agree.

| `--experimental` | What it emits for a dispatcher                                                                                                                                                                                                                                       |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compatibility`  | **The default.** The dispatcher is kept intact: the public `$id` accepts the **union** of every listed shape (codegen emits `V1 \| V2 \| …`; the docs fold all versions into one page). Output is unchanged from before the flag existed.                            |
| `none`           | The dispatcher is **dropped**; the public `$id` exposes only the **latest `stable`** versioned shape. Pre-release / older shapes never reach the public surface. (If a dispatcher has no `stable` shape, the latest shape overall is used and a warning is emitted.) |
| `unstable`       | The public `$id` exposes the **latest pre-release** (`alpha` or `beta`) shape, falling back to the latest `stable` shape when none is pre-release. Use it to preview the shape OCF is moving toward.                                                                 |

"Latest" is the highest `.v#` number among the candidate shapes. Under `none` / `unstable` the
dispatcher collapses to the single selected shape — re-homed onto the dispatcher's stable public
`$id`, with every other versioned shape removed from the output entirely (no standalone type, doc
page, or composed file). A property that references the dispatcher's public `$id` keeps working:
that `$id` now resolves to the collapsed shape.

```bash
# Default: dispatchers stay unions / folded pages.
npm run schema:gen-types -- --out types.d.ts
# Pin the public surface to the latest stable shape only.
npm run schema:gen-types -- --out types.d.ts --experimental none
# Preview the upcoming (alpha/beta) shape.
npm run docs:generate -- --experimental unstable
```
