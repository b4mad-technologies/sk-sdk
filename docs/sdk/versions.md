# Versions

The SDK reads and acts in a Spellkave world through a package called
`@spellkave/bindings`. The bindings describe the tables and actions that a
world offers. An SDK version works with a world when that world offers what
the SDK's bindings version describes.

To find out whether your SDK fits a world:

1. Look up the bindings version your SDK uses. [Bindings versions](../reference/bindings.md)
   lists what each package in this checkout declares and what the lockfile
   installs. In your own project, `npm ls @spellkave/bindings` shows the
   installed version.
2. Tell your world operator that version. The operator knows whether the
   world serves it.

The SDK also checks the names and shapes it uses when it connects, and
reports an error if the world does not offer them.
