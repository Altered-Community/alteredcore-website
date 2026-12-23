//! Lightweight, safe HTML5 fragment DOM backed by `html5ever` 0.40.
//!
//! Used for exact DOM post-processing in `sanitize` (strict `<iframe>` removal and
//! `<a target="_blank">` `rel` enforcement) and DOM rewriting in `newsletter::content`.

use std::borrow::Cow;
use std::cell::{Cell, RefCell};
use std::io;
use std::rc::{Rc, Weak};

use html5ever::interface::{
    Attribute, ElemName, ElementFlags, NodeOrText, QualName, QuirksMode, TreeSink,
};
use html5ever::serialize::{AttrRef, Serialize, SerializeOpts, Serializer, TraversalScope, serialize};
use html5ever::tendril::TendrilSink;
use html5ever::{ParseOpts, parse_fragment};
use markup5ever::{LocalName, Namespace, local_name, ns};
use tendril::StrTendril;

pub(crate) type Handle = Rc<Node>;
type WeakHandle = Weak<Node>;

pub(crate) enum NodeData {
    Document,
    Doctype {
        name: StrTendril,
    },
    Text {
        contents: RefCell<StrTendril>,
    },
    Comment {
        contents: StrTendril,
    },
    Element {
        name: QualName,
        attrs: RefCell<Vec<Attribute>>,
        template_contents: RefCell<Option<Handle>>,
        mathml_annotation_xml_integration_point: bool,
    },
    ProcessingInstruction {
        target: StrTendril,
        contents: StrTendril,
    },
}

pub(crate) struct Node {
    pub(crate) parent: Cell<Option<WeakHandle>>,
    pub(crate) children: RefCell<Vec<Handle>>,
    pub(crate) data: NodeData,
}

impl Node {
    fn new(data: NodeData) -> Handle {
        Rc::new(Self {
            parent: Cell::new(None),
            children: RefCell::new(Vec::new()),
            data,
        })
    }

    pub(crate) fn new_element(tag: &str, attrs: Vec<(&str, &str)>) -> Handle {
        let name = QualName::new(None, ns!(html), LocalName::from(tag));
        let attr_vec = attrs
            .into_iter()
            .map(|(k, v)| Attribute {
                name: QualName::new(None, ns!(), LocalName::from(k)),
                value: StrTendril::from(v),
            })
            .collect();
        Self::new(NodeData::Element {
            name,
            attrs: RefCell::new(attr_vec),
            template_contents: RefCell::new(None),
            mathml_annotation_xml_integration_point: false,
        })
    }

    pub(crate) fn new_text(text: &str) -> Handle {
        Self::new(NodeData::Text {
            contents: RefCell::new(StrTendril::from(text)),
        })
    }

    pub(crate) fn parent_node(&self) -> Option<Handle> {
        let weak = self.parent.take();
        let upgraded = weak.as_ref().and_then(Weak::upgrade);
        self.parent.set(weak);
        upgraded
    }

    pub(crate) fn tag_name(&self) -> Option<&str> {
        match &self.data {
            NodeData::Element { name, .. } => Some(&name.local),
            _ => None,
        }
    }

    pub(crate) fn get_attr(&self, key: &str) -> Option<String> {
        match &self.data {
            NodeData::Element { attrs, .. } => attrs
                .borrow()
                .iter()
                .find(|a| str::eq_ignore_ascii_case(&a.name.local, key))
                .map(|a| a.value.to_string()),
            _ => None,
        }
    }

    pub(crate) fn set_attr(&self, key: &str, value: &str) {
        if let NodeData::Element { attrs, .. } = &self.data {
            let mut list = attrs.borrow_mut();
            if let Some(existing) = list
                .iter_mut()
                .find(|a| str::eq_ignore_ascii_case(&a.name.local, key))
            {
                existing.value = StrTendril::from(value);
            } else {
                list.push(Attribute {
                    name: QualName::new(None, ns!(), LocalName::from(key)),
                    value: StrTendril::from(value),
                });
            }
        }
    }

    pub(crate) fn remove_attr(&self, key: &str) {
        if let NodeData::Element { attrs, .. } = &self.data {
            attrs
                .borrow_mut()
                .retain(|a| !str::eq_ignore_ascii_case(&a.name.local, key));
        }
    }

    pub(crate) fn text_content(&self) -> String {
        let mut out = String::new();
        self.collect_text(&mut out);
        out
    }

    fn collect_text(&self, out: &mut String) {
        match &self.data {
            NodeData::Text { contents } => out.push_str(&contents.borrow()),
            _ => {
                for child in self.children.borrow().iter() {
                    child.collect_text(out);
                }
            }
        }
    }

    pub(crate) fn append_child(parent: &Handle, child: Handle) {
        detach(&child);
        child.parent.set(Some(Rc::downgrade(parent)));
        parent.children.borrow_mut().push(child);
    }

    pub(crate) fn replace_child(parent: &Handle, old: &Handle, new_node: Handle) -> bool {
        detach(&new_node);
        let mut kids = parent.children.borrow_mut();
        if let Some(pos) = kids.iter().position(|c| Rc::ptr_eq(c, old)) {
            old.parent.set(None);
            new_node.parent.set(Some(Rc::downgrade(parent)));
            kids[pos] = new_node;
            true
        } else {
            false
        }
    }
}

pub(crate) fn detach(node: &Handle) {
    if let Some(parent) = node.parent_node() {
        parent
            .children
            .borrow_mut()
            .retain(|c| !Rc::ptr_eq(c, node));
        node.parent.set(None);
    }
}

/// Element name wrapper returned by `TreeSink::elem_name`.
#[derive(Debug)]
pub(crate) struct ElemNameRef<'a>(&'a QualName);

impl ElemName for ElemNameRef<'_> {
    fn ns(&self) -> &Namespace {
        &self.0.ns
    }

    fn local_name(&self) -> &LocalName {
        &self.0.local
    }
}

struct DomSink {
    document: Handle,
    quirks_mode: Cell<QuirksMode>,
}

impl DomSink {
    fn new() -> Self {
        Self {
            document: Node::new(NodeData::Document),
            quirks_mode: Cell::new(QuirksMode::NoQuirks),
        }
    }

    fn append_node_or_text(&self, parent: &Handle, child: NodeOrText<Handle>) {
        match child {
            NodeOrText::AppendNode(node) => {
                Node::append_child(parent, node);
            }
            NodeOrText::AppendText(text) => {
                let merged = {
                    let kids = parent.children.borrow();
                    if let Some(last) = kids.last()
                        && let NodeData::Text { contents } = &last.data
                    {
                        contents.borrow_mut().push_tendril(&text);
                        true
                    } else {
                        false
                    }
                };
                if !merged {
                    let node = Node::new(NodeData::Text {
                        contents: RefCell::new(text),
                    });
                    Node::append_child(parent, node);
                }
            }
        }
    }
}

impl TreeSink for DomSink {
    type Handle = Handle;
    type Output = Handle;
    type ElemName<'a>
        = ElemNameRef<'a>
    where
        Self: 'a;

    fn finish(self) -> Self::Output {
        self.document
    }

    fn parse_error(&self, _msg: Cow<'static, str>) {}

    fn get_document(&self) -> Self::Handle {
        self.document.clone()
    }

    fn elem_name<'a>(&'a self, target: &'a Self::Handle) -> Self::ElemName<'a> {
        match &target.data {
            NodeData::Element { name, .. } => ElemNameRef(name),
            _ => panic!("elem_name called on non-element"),
        }
    }

    fn create_element(
        &self,
        name: QualName,
        attrs: Vec<Attribute>,
        flags: ElementFlags,
    ) -> Self::Handle {
        let template_contents = if flags.template {
            Some(Node::new(NodeData::Document))
        } else {
            None
        };
        Node::new(NodeData::Element {
            name,
            attrs: RefCell::new(attrs),
            template_contents: RefCell::new(template_contents),
            mathml_annotation_xml_integration_point: flags.mathml_annotation_xml_integration_point,
        })
    }

    fn create_comment(&self, text: StrTendril) -> Self::Handle {
        Node::new(NodeData::Comment { contents: text })
    }

    fn create_pi(&self, target: StrTendril, data: StrTendril) -> Self::Handle {
        Node::new(NodeData::ProcessingInstruction {
            target,
            contents: data,
        })
    }

    fn append(&self, parent: &Self::Handle, child: NodeOrText<Self::Handle>) {
        self.append_node_or_text(parent, child);
    }

    fn append_based_on_parent_node(
        &self,
        element: &Self::Handle,
        prev_element: &Self::Handle,
        child: NodeOrText<Self::Handle>,
    ) {
        if element.parent_node().is_some() {
            self.append_before_sibling(element, child);
        } else {
            self.append(prev_element, child);
        }
    }

    fn append_doctype_to_document(
        &self,
        name: StrTendril,
        _public_id: StrTendril,
        _system_id: StrTendril,
    ) {
        let node = Node::new(NodeData::Doctype { name });
        Node::append_child(&self.document, node);
    }

    fn get_template_contents(&self, target: &Self::Handle) -> Self::Handle {
        if let NodeData::Element {
            template_contents, ..
        } = &target.data
        {
            template_contents
                .borrow()
                .clone()
                .expect("template element must have template_contents")
        } else {
            panic!("get_template_contents called on non-element")
        }
    }

    fn same_node(&self, x: &Self::Handle, y: &Self::Handle) -> bool {
        Rc::ptr_eq(x, y)
    }

    fn set_quirks_mode(&self, mode: QuirksMode) {
        self.quirks_mode.set(mode);
    }

    fn append_before_sibling(&self, sibling: &Self::Handle, new_node: NodeOrText<Self::Handle>) {
        let Some(parent) = sibling.parent_node() else {
            return;
        };
        let pos = parent
            .children
            .borrow()
            .iter()
            .position(|c| Rc::ptr_eq(c, sibling));
        let Some(idx) = pos else {
            return;
        };

        match new_node {
            NodeOrText::AppendNode(node) => {
                detach(&node);
                // Re-find index in case node was an earlier sibling of the same parent.
                let mut kids = parent.children.borrow_mut();
                let insert_idx = kids
                    .iter()
                    .position(|c| Rc::ptr_eq(c, sibling))
                    .unwrap_or(kids.len());
                node.parent.set(Some(Rc::downgrade(&parent)));
                kids.insert(insert_idx, node);
            }
            NodeOrText::AppendText(text) => {
                if idx > 0 {
                    let kids = parent.children.borrow();
                    if let NodeData::Text { contents } = &kids[idx - 1].data {
                        contents.borrow_mut().push_tendril(&text);
                        return;
                    }
                }
                let node = Node::new(NodeData::Text {
                    contents: RefCell::new(text),
                });
                node.parent.set(Some(Rc::downgrade(&parent)));
                parent.children.borrow_mut().insert(idx, node);
            }
        }
    }

    fn add_attrs_if_missing(&self, target: &Self::Handle, attrs: Vec<Attribute>) {
        if let NodeData::Element {
            attrs: existing, ..
        } = &target.data
        {
            let mut list = existing.borrow_mut();
            for attr in attrs {
                if !list.iter().any(|a| a.name == attr.name) {
                    list.push(attr);
                }
            }
        }
    }

    fn remove_from_parent(&self, target: &Self::Handle) {
        detach(target);
    }

    fn reparent_children(&self, node: &Self::Handle, new_parent: &Self::Handle) {
        let moved: Vec<Handle> = node.children.borrow_mut().drain(..).collect();
        for child in moved {
            child.parent.set(Some(Rc::downgrade(new_parent)));
            new_parent.children.borrow_mut().push(child);
        }
    }

    fn is_mathml_annotation_xml_integration_point(&self, handle: &Self::Handle) -> bool {
        matches!(
            handle.data,
            NodeData::Element {
                mathml_annotation_xml_integration_point: true,
                ..
            }
        )
    }
}

struct SerializableHandle(Handle);

impl Serialize for SerializableHandle {
    fn serialize<S>(&self, serializer: &mut S, traversal_scope: TraversalScope) -> io::Result<()>
    where
        S: Serializer,
    {
        let node = &self.0;
        match &node.data {
            NodeData::Element { name, attrs, .. } => {
                if traversal_scope == TraversalScope::IncludeNode {
                    let attrs_ref = attrs.borrow();
                    let attr_iter = attrs_ref.iter().map(|a| {
                        let attr_ref: AttrRef<'_> = (&a.name, &a.value);
                        attr_ref
                    });
                    serializer.start_elem(name.clone(), attr_iter)?;
                }
                for child in node.children.borrow().iter() {
                    SerializableHandle(child.clone())
                        .serialize(serializer, TraversalScope::IncludeNode)?;
                }
                if traversal_scope == TraversalScope::IncludeNode {
                    serializer.end_elem(name.clone())?;
                }
                Ok(())
            }
            NodeData::Document => {
                for child in node.children.borrow().iter() {
                    SerializableHandle(child.clone())
                        .serialize(serializer, TraversalScope::IncludeNode)?;
                }
                Ok(())
            }
            NodeData::Doctype { name, .. } => serializer.write_doctype(name),
            NodeData::Text { contents } => serializer.write_text(&contents.borrow()),
            NodeData::Comment { contents } => serializer.write_comment(contents),
            NodeData::ProcessingInstruction { target, contents } => {
                serializer.write_processing_instruction(target, contents)
            }
        }
    }
}

/// Parse an HTML fragment in a `<div>` context and return the synthetic root element whose children
/// are the fragment's top-level nodes.
pub(crate) fn parse_html_fragment(html: &str) -> Handle {
    let context = QualName::new(None, ns!(html), local_name!("div"));
    let doc = parse_fragment(
        DomSink::new(),
        ParseOpts::default(),
        context,
        Vec::new(),
        false,
    )
    .one(html);
    // html5ever fragment parsing wraps fragment children inside a synthetic `<html>` element
    // directly under Document.
    let first = doc.children.borrow().first().cloned();
    first.unwrap_or(doc)
}

/// Serialize the children of `root` back into an HTML5 fragment string.
pub(crate) fn serialize_children(root: &Handle) -> String {
    let mut buf = Vec::new();
    let opts = SerializeOpts {
        scripting_enabled: true,
        traversal_scope: TraversalScope::ChildrenOnly(None),
        create_missing_parent: false,
    };
    let _ = serialize(&mut buf, &SerializableHandle(root.clone()), opts);
    String::from_utf8(buf).unwrap_or_default()
}
