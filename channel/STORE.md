# Channel Store packaging

Sideloading is enough for personal use. Publishing to the Roku Channel Store needs a **packaged** (signed) channel plus store listing assets and certification.

## Package on a developer Roku

1. Enable developer mode; note device IP.
2. Generate a signing key **on the device** (once per Dev ID):

```bash
telnet <ROKU_IP> 8080
# in the roku shell:
genkey
# follow prompts; save the password and Dev ID shown
```

3. Sideload your unsigned zip via **Installer** (as usual).
4. Open the device web UI → **Package Utilities** (not Installer).
5. Enter the **genkey packaging password** (not the `rokudev` web password).
6. Click **Package** — download the `.pkg`.

`genkey` password ≠ `rokudev` installer password.

## Store listing checklist

Before submitting in the [Roku Developer Dashboard](https://developer.roku.com/):

- [ ] Signed `.pkg` from Package Utilities
- [ ] Channel name, description, categories
- [ ] Poster / screenshots at required sizes (see Roku Channel Store artwork specs)
- [ ] Privacy policy URL (OAuth + Photos access)
- [ ] Support contact email
- [ ] Confirm Photos Picker / OAuth app is ready for production (leave Testing only if the channel stays private/beta)

## Manifest notes

This channel uses `ui_resolutions=fhd` and includes FHD/HD/SD splash + icon assets under `images/`. Bump `major_version` / `minor_version` / `build_version` in `manifest` for each store upload.

## Recommendation

For a personal slideshow, keep using **sideload + Cloud Run**. Channel Store adds review, policy, and ongoing OAuth verification overhead that is unnecessary unless you want other people to install it.
