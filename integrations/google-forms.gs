// Install a trigger for a new, dedicated Google Form used with CampusHub.
function installCampusHubTrigger() {
  const form = FormApp.getActiveForm();
  if (!form) throw new Error('테스트 Google Form에서 연결한 Apps Script로 실행하세요.');
  const exists = ScriptApp.getProjectTriggers().some(trigger =>
    trigger.getHandlerFunction() === 'sendCampusHubResponse' && trigger.getTriggerSourceId() === form.getId());
  if (!exists) ScriptApp.newTrigger('sendCampusHubResponse').forForm(form).onFormSubmit().create();
}

function sendCampusHubResponse(event) {
  const properties = PropertiesService.getScriptProperties();
  const origin = properties.getProperty('CAMPUSHUB_ORIGIN');
  const secret = properties.getProperty('CAMPUSHUB_FORMS_SECRET');
  if (!/^https:\/\/[^\s/]+\/?$/.test(origin || '') || !secret || secret.length < 24) {
    throw new Error('CampusHub HTTPS 주소와 연결 키를 확인하세요.');
  }
  const response = event.response;
  const fields = Object.fromEntries(response.getItemResponses().map(item =>
    [item.getItem().getTitle(), String(item.getResponse())]));
  const payload = { formId: event.source.getId(), responseId: response.getId(), category: fields['분류'], title: fields['제목'], body: fields['내용'] };
  const result = UrlFetchApp.fetch(origin.replace(/\/$/, '') + '/api/integrations/forms', {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(payload),
    headers: { Authorization: 'Bearer ' + secret }, followRedirects: false, muteHttpExceptions: true,
  });
  if (result.getResponseCode() !== 200) throw new Error('CampusHub 접수 실패: HTTP ' + result.getResponseCode());
}
