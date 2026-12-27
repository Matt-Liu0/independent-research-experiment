# Experiment 3 regressions (plan Step 7). Reads outputs/exp3/exp3_long.csv from `npm run score`.
#
#   Rscript analysis/exp3_models.R [path/to/exp3_long.csv]
#
# Needs lme4: install.packages("lme4")
#
# Models (which one is primary is still Noah's call):
#   spec:  correct ~ model + arm + distance level + flow label, random intercepts for person and flow
#   deck:  miss ~ format + nudge + model + mentioned, same random effects. Runs only once `mentioned`
#          (D6) is coded; until then it is fitted without `mentioned` and says so.
#   H4:    format-only vs. model-only, compared by AIC.
#
# Scored rows: V_probe on the 33 A-wording items with both V_probe and S present (as in summary.csv).
suppressPackageStartupMessages(library(lme4))

args <- commandArgs(trailingOnly = TRUE)
path <- if (length(args) >= 1) args[1] else "outputs/exp3/exp3_long.csv"
d <- read.csv(path, stringsAsFactors = FALSE, na.strings = "")

d <- subset(d, wording == "A" & !is.na(V_probe) & !is.na(S))
if (nrow(d) == 0) stop("No scored rows (A wording with V_probe and S) in ", path)

d$miss <- as.integer(d$miss == "true" | d$miss == TRUE)
d$correct <- 1L - d$miss
d$person <- factor(d$studyCode)
d$flow <- factor(d$itemId)
d$model <- factor(d$configId)
d$format <- factor(d$arm, levels = intersect(c("open", "structured", "case"), unique(d$arm)))
# Site flows are distance 0; held-out flows 1 or 2.
d$distance <- factor(d$distance)
# Held-out flows have no say-do label; they get their own level so they stay in the model.
# That level is the same thing as distance 1 or 2, so the spec model reports "rank deficient,
# dropping 1 column": expected, and the remaining coefficients are unaffected.
d$label <- factor(ifelse(is.na(d$label), "held_out", d$label))
d$label <- relevel(d$label, ref = if ("consistent" %in% levels(d$label)) "consistent" else levels(d$label)[1])
d$nudge <- factor(ifelse(is.na(d$friction), "none", d$friction))

cat(sprintf("Scored rows: %d (%d people, %d models, %d flows)\n\n", nrow(d), nlevels(d$person), nlevels(d$model), nlevels(d$flow)))

# Drop terms with a single level (e.g. one model, or one arm in a pilot), which glmer cannot estimate.
usable <- function(terms) terms[vapply(terms, function(t) nlevels(droplevels(d[[t]])) > 1, logical(1))]
fit <- function(outcome, terms, label) {
  terms <- usable(terms)
  rhs <- paste(c(if (length(terms)) terms else "1", "(1 | person)", "(1 | flow)"), collapse = " + ")
  f <- as.formula(paste(outcome, "~", rhs))
  cat("==== ", label, ": ", deparse(f, width.cutoff = 200L), "\n", sep = "")
  m <- tryCatch(glmer(f, data = d, family = binomial, control = glmerControl(optimizer = "bobyqa")),
                error = function(e) { cat("  did not fit: ", conditionMessage(e), "\n\n", sep = ""); NULL })
  if (!is.null(m)) { print(summary(m)$coefficients); cat(sprintf("AIC %.1f\n\n", AIC(m))) }
  m
}

spec <- fit("correct", c("model", "format", "distance", "label"), "spec")

has_mentioned <- "mentioned" %in% names(d) && any(!is.na(d$mentioned))
if (has_mentioned) {
  d$mentioned <- factor(d$mentioned)
  deck <- fit("miss", c("format", "nudge", "model", "mentioned"), "deck")
} else {
  cat("`mentioned` is not coded yet (D6), so the deck model is fitted without it.\n")
  deck <- fit("miss", c("format", "nudge", "model"), "deck (no mentioned)")
}

format_only <- fit("miss", "format", "H4 format only")
model_only <- fit("miss", "model", "H4 model only")
if (!is.null(format_only) && !is.null(model_only)) {
  cat(sprintf("H4: AIC format-only %.1f vs. model-only %.1f (lower is better)\n", AIC(format_only), AIC(model_only)))
}
