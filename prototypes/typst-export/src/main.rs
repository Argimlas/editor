mod captions;
mod critic;

use std::{env, fs, path::Path, process::ExitCode};

use pulldown_cmark::Options;
use typst::foundations::{Dict, IntoValue};
use typst_as_lib::{
    TypstEngine, cached_file_resolver::IntoCachedFileResolver, file_resolver::FileSystemResolver,
    typst_kit_options::TypstKitFontOptions,
};
use typst_layout::PagedDocument;

const TEMPLATE: &str = include_str!("../templates/submission.typ");
const PACKAGES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/packages");

fn main() -> ExitCode {
    let args: Vec<String> = env::args().collect();
    let [_, input, output] = args.as_slice() else {
        eprintln!("usage: typst-export <input.md> <output.pdf>");
        return ExitCode::FAILURE;
    };
    match export(Path::new(input), Path::new(output)) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}

pub fn markdown_options() -> Options {
    Options::ENABLE_TABLES | Options::ENABLE_FOOTNOTES | Options::ENABLE_YAML_STYLE_METADATA_BLOCKS
}

fn export(input: &Path, output: &Path) -> Result<(), String> {
    let input = input
        .canonicalize()
        .map_err(|e| format!("{}: {e}", input.display()))?;
    let markdown = fs::read_to_string(&input).map_err(|e| format!("{}: {e}", input.display()))?;
    let markdown = captions::pandoc_to_figures(&critic::strip_comments(&markdown));
    let root = input.parent().expect("a canonical file path has a parent");

    let engine = TypstEngine::builder()
        .main_file(TEMPLATE)
        .search_fonts_with(TypstKitFontOptions::default().include_system_fonts(false))
        .add_file_resolver(
            FileSystemResolver::new(root.into())
                .local_package_root(PACKAGES.into())
                .into_cached(),
        )
        .build();

    let mut inputs = Dict::new();
    inputs.insert("markdown".into(), markdown.into_value());

    let result = engine.compile_with_input::<_, PagedDocument>(inputs);
    for warning in &result.warnings {
        eprintln!("warning: {}", warning.message);
    }
    let document = result.output.map_err(|e| e.to_string())?;

    let pdf = typst_pdf::pdf(&document, &Default::default()).map_err(|errors| {
        errors
            .iter()
            .map(|e| e.message.to_string())
            .collect::<Vec<_>>()
            .join("\n")
    })?;
    fs::write(output, pdf).map_err(|e| format!("{}: {e}", output.display()))
}
