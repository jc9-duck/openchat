# Reviewed configuration

`model.json` is the one model OpenChat uses (#27, partly). The chat function, its IAM policy (`infra/dev/chat.tf`), and the model name in the web app all read this file. The browser cannot choose or send a model.

Before changing it, review the new model's license and price, then update [`docs/cost.md`](../docs/cost.md).

`additionalModelRequestFields` is sent with every request. It asks the model not to reason, which would use up output tokens. **AWS does not document this field for this model**, so check it with the call in [`infra/README.md`](../infra/README.md#chat-f-29-f-30) after any change. The function discards reasoning output either way.
