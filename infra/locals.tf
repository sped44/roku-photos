locals {
  public_base_url = trimspace(trimsuffix(
    var.public_base_url != "" ? var.public_base_url : "https://roku-photos-dliuigqxeq-uw.a.run.app",
    "/",
  ))
}
