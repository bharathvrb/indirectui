describe('Quote journey, quote retry and Mark completed', function() {
  'use strict';
  var root, scope, q, timeout, compile, service, loads, retries, completions, element, template, originalConfig;

  beforeAll(function(done) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', '/base/src/app/components/quote-detail/quote-detail.html');
    xhr.onload = function() { template = xhr.responseText; done(); };
    xhr.onerror = function() { done.fail('Cannot load quote detail template'); };
    xhr.send();
  });

  beforeEach(function() { originalConfig = window.APP_CONFIG; });

  afterEach(function() {
    window.APP_CONFIG = originalConfig;
    if (scope) scope.$destroy();
    if (element) element.remove();
    element = null;
  });

  // Synthetic quote following the real OMW step names.
  function fixture(state) {
    return {
      quoteRequestId: 'PARTNER-QUOTE-1-SYNTHETIC', externalId: 'EXT-SYNTHETIC', state: state || 'FAILED',
      dynamicsAccountId: 'ACC-SYNTHETIC',
      supportTicketNumber: 'SUP-SYNTHETIC', sites: [], contacts: [],
      stepExecutions: [
        { id: 1, stepName: 'ADDRESS_VALIDATION', stepStatus: 'SUCCESS', attemptCount: 1, maxRetries: 3,
          startedAt: '2026-09-28T13:59:00Z', completedAt: '2026-09-28T13:59:04Z' },
        { id: 2, stepName: 'CREATE_CONTACT', stepStatus: 'SUCCESS', attemptCount: 1, maxRetries: 3 },
        { id: 5, stepName: 'CREATE_PROPOSAL', stepStatus: 'FAILURE', attemptCount: 3, maxRetries: 3,
          startedAt: '2026-09-28T14:00:00Z', createdAt: '2026-09-28T14:00:50Z' },
        { id: 6, stepName: 'ADD_SITE', stepStatus: 'PENDING', attemptCount: 0, maxRetries: 3, itemId: 'SITE-1' },
        { id: 9, stepName: 'CONTRACT_GENERATION', stepStatus: 'PENDING', attemptCount: 0, maxRetries: 3 }
      ],
      errorDetails: [
        { id: 70, stepExecutionId: 5, errorSource: 'CREATE_PROPOSAL', errorCode: 'CREATE_PROPOSAL_POLLING_ERROR',
          errorMessage: 'Polling API timed out', createdAt: '2026-09-28T14:00:52Z' },
        { id: 71, stepExecutionId: null, errorSource: 'GATEWAY', errorCode: 'UNLINKED', createdAt: '2026-09-28T13:00:00Z' }
      ],
      events: []
    };
  }

  function start(options) {
    options = options || {};
    window.APP_CONFIG = angular.extend({}, originalConfig, { features: { retryEnabled: !!options.retryEnabled } });
    loads = []; retries = []; completions = [];
    service = {
      getQuote: jasmine.createSpy('getQuote').and.callFake(function() { var d = q.defer(); loads.push(d); return d.promise; }),
      retryQuote: jasmine.createSpy('retryQuote').and.callFake(function() { var d = q.defer(); retries.push(d); return d.promise; }),
      completeQuote: jasmine.createSpy('completeQuote').and.callFake(function() { var d = q.defer(); completions.push(d); return d.promise; }),
      canDownloadContract: function() { return false; }
    };
    angular.mock.module('quoteManagement', function($provide) {
      $provide.value('QuoteService', service);
      $provide.value('AuthService', {
        getUser: function() { return { name: 'Synthetic operator' }; },
        isAuthenticated: function() { return true; },
        getReturnUrl: function() { return '/quotes'; }
      });
    });
    angular.mock.inject(function($rootScope, $q, $timeout, $compile, $controller, $templateCache) {
      root = $rootScope; q = $q; timeout = $timeout; compile = $compile;
      ['login/login', 'quote-list/quote-list', 'quote-detail/quote-detail', 'support-tickets/support-tickets'].forEach(function(path) {
        $templateCache.put('app/components/' + path + '.html', '<div></div>');
      });
      scope = root.$new();
      scope.canUpdateQuotes = options.canUpdate !== false;
      $controller('QuoteDetailCtrl', { $scope: scope, $routeParams: { id: 'PARTNER-QUOTE-1-SYNTHETIC' } });
    });
    loads[0].resolve({ data: options.data || fixture() });
    root.$digest();
    element = compile('<div>' + template + '</div>')(scope);
    angular.element(document.body).append(element);
    root.$digest();
    return element[0];
  }
  function flushFocus() { timeout.flush(0); }
  function failedStep() { return scope.processingSteps.filter(function(s) { return s.id === 5; })[0]; }
  function key(name, shift) { return { key: name, shiftKey: !!shift, preventDefault: jasmine.createSpy('preventDefault') }; }

  function click(node) { node.dispatchEvent(new MouseEvent('click', { bubbles: true })); root.$digest(); }
  function rowNames(page) { return Array.prototype.map.call(page.querySelectorAll('#detail-panel-processing .qm-steprow:not(.qm-steprow-orphans) .qm-steprow-name'), function(n) { return n.textContent.trim(); }); }

  describe('the summary card and the one Processing tab', function() {
    it('shows the failure once, with a single action, and the coloured step tiles behind one Show all / Hide steps button', function() {
      var page = start();
      expect(page.querySelectorAll('.qm-spotlight').length).toBe(1);
      expect(page.querySelectorAll('.qm-spotlight-actions button').length).toBe(1);
      expect(page.querySelector('#spotlight-errors').textContent).toContain('View details');
      expect(page.querySelector('#spotlight-steps')).toBeNull();
      var toggle = page.querySelector('#journey-steps-toggle');
      expect(toggle.textContent).toContain('Show all 5 steps');
      expect(page.querySelector('#journey-steps').classList.contains('is-open')).toBe(false);
      click(toggle);
      expect(toggle.textContent).toContain('Hide steps');
      expect(page.querySelector('#journey-steps').classList.contains('is-open')).toBe(true);
      var tiles = page.querySelectorAll('#journey-steps .qm-step');
      expect(Array.prototype.map.call(tiles, function(t) { return /is-(\w+)/.exec(t.className)[1]; })).toEqual(['success', 'success', 'failure', 'pending', 'pending']);
      expect(tiles[0].textContent).toContain('Success');
      expect(tiles[2].textContent).toContain('Failed');
    });

    it('opens a step in the Processing tab when its tile is clicked', function() {
      var page = start();
      click(page.querySelector('#journey-steps-toggle'));
      click(page.querySelector('#journey-steps .qm-step.is-failure .qm-step-open'));
      expect(scope.activeTab).toBe('processing');
      expect(page.querySelector('#detail-panel-processing .qm-steprow.is-failure').classList.contains('is-open')).toBe(true);
    });

    it('has no Errors tab and no errors pop-up: the failed step and its errors are in the Processing tab', function() {
      var page = start();
      expect(scope.tabs.map(function(t) { return t.id; })).not.toContain('errors');
      expect(page.querySelector('#detail-tab-errors, #detail-panel-errors, #error-dialog')).toBeNull();
      expect(scope.tabs.map(function(t) { return t.id; })).toContain('processing');
    });

    it('opens the Processing tab with the failed step open and its error shown, from View details', function() {
      var page = start();
      var button = page.querySelector('#spotlight-errors');
      expect(scope.activeTab).not.toBe('processing');
      angular.element(button).triggerHandler('click');
      root.$digest();
      expect(scope.activeTab).toBe('processing');
      var failed = page.querySelector('#detail-panel-processing .qm-steprow.is-failure');
      expect(failed.querySelector('.qm-steprow-name').textContent.trim()).toBe('CREATE_PROPOSAL');
      expect(failed.classList.contains('is-open')).toBe(true);
      var cards = failed.querySelectorAll('.qm-error');
      expect(cards.length).toBe(1);
      expect(cards[0].textContent).toContain('CREATE_PROPOSAL_POLLING_ERROR');
      expect(cards[0].textContent).toContain('Polling API timed out');
      expect(failed.querySelector('.qm-steprow-errs').getAttribute('aria-expanded')).toBe('true');
      expect(failed.querySelector('.qm-steprow-errs').textContent).toContain('1 error');
      flushFocus();
      expect(document.activeElement).toBe(failed);
    });

    it('opens the failed step by default when the Processing tab is opened on its own, and any step with errors can be toggled', function() {
      var page = start();
      scope.setTab('processing'); root.$digest();
      var failed = page.querySelector('#detail-panel-processing .qm-steprow.is-failure');
      expect(failed.classList.contains('is-open')).toBe(true);
      click(failed.querySelector('.qm-steprow-errs'));
      expect(failed.classList.contains('is-open')).toBe(false);
      expect(failed.querySelectorAll('.qm-error').length).toBe(0);
      expect(failed.querySelector('.qm-steprow-errs').getAttribute('aria-expanded')).toBe('false');
      click(failed.querySelector('.qm-steprow-errs'));
      expect(failed.querySelectorAll('.qm-error').length).toBe(1);
      // Steps without errors have nothing to open.
      expect(page.querySelectorAll('#detail-panel-processing .qm-steprow:not(.is-failure) .qm-steprow-errs').length).toBe(0);
    });

    it('lists an error that belongs to no step under "Other errors", so nothing QuoteData reported is left out', function() {
      var page = start();
      scope.setTab('processing'); root.$digest();
      var orphans = page.querySelector('#detail-panel-processing .qm-steprow-orphans');
      expect(orphans.textContent).toContain('Other errors');
      expect(orphans.querySelectorAll('.qm-error').length).toBe(1);
      expect(orphans.textContent).toContain('UNLINKED');
      expect(page.querySelector('#detail-panel-processing .qm-steprow.is-failure').textContent).not.toContain('UNLINKED');
      scope.ui.stepFocus = 'success'; root.$digest();
      expect(page.querySelector('#detail-panel-processing .qm-steprow-orphans')).toBeNull(); // not part of a status pick
    });

    it('says so when QuoteData sent no error details for the failed step', function() {
      var data = fixture(); data.errorDetails = [];
      var page = start({ data: data });
      scope.setTab('processing'); root.$digest();
      var failed = page.querySelector('#detail-panel-processing .qm-steprow.is-failure');
      expect(failed.textContent).toContain('QuoteData sent no error details for this step.');
      expect(failed.querySelectorAll('.qm-error').length).toBe(0);
      expect(failed.querySelector('.qm-steprow-errs')).toBeNull();
    });

    it('does not open the retry dialog while a Mark completed dialog is open', function() {
      var page = start({ retryEnabled: true });
      scope.completeDialogOpen = true;
      scope.openRetryDialog();
      expect(scope.retry.open).toBe(false);
    });
  });

  describe('journey card', function() {
    it('shows progress and the step in order under its actual name, with no phase groups', function() {
      var page = start();
      var ring = page.querySelector('.qm-ring');
      expect(ring.getAttribute('aria-label')).toBe('2 of 5 steps finished');
      expect(ring.textContent).toContain('40%');
      // The failure panel below already names the step, so the status line stays empty then.
      expect(page.querySelector('.qm-spotlight h3').textContent).toContain('CREATE_PROPOSAL failed');
      expect(page.querySelector('.qm-journey-status').textContent.trim()).toBe('');
      expect(page.querySelectorAll('.qm-phase, .qm-phases').length).toBe(0);
      scope.setTab('processing'); root.$digest();
      // Failed steps first, then pending, then finished ones; each group by step order.
      expect(rowNames(page)).toEqual(['CREATE_PROPOSAL', 'ADD_SITE', 'CONTRACT_GENERATION', 'ADDRESS_VALIDATION', 'CREATE_CONTACT']);
      var numbers = Array.prototype.map.call(page.querySelectorAll('#detail-panel-processing .qm-steprow-no'), function(n) { return n.textContent.trim(); }).slice(0, 5);
      expect(numbers.length).toBe(5);
      expect(page.querySelector('.qm-journey-counts').textContent.replace(/\s+/g, ' ')).toContain('2 success 1 failed 2 pending');
    });

    it('shows the failure summary (UI-03) with stage, step, error code and message only when the quote failed', function() {
      var page = start();
      var summary = page.querySelector('#failure-summary');
      expect(summary.textContent).toContain('CREATE_PROPOSAL failed');
      expect(summary.textContent).toContain('Step 3 of 5');
      expect(summary.textContent).toContain('CREATE_PROPOSAL_POLLING_ERROR');
      expect(summary.textContent).toContain('Polling API timed out');
      expect(summary.textContent).not.toMatch(/attempt/i);
    });

    it('omits the failure summary while the quote is not in a failed state', function() {
      var page = start({ data: fixture('IN_PROGRESS') });
      expect(page.querySelector('#failure-summary')).toBeNull();
      expect(page.querySelector('.qm-journey')).not.toBeNull();
    });

    it('hides the journey when QuoteData returns no steps', function() {
      var data = fixture(); data.stepExecutions = []; data.errorDetails = [];
      var page = start({ data: data });
      expect(page.querySelector('.qm-journey')).toBeNull();
      expect(scope.journey.status).toBe('empty');
    });
  });

  describe('Not required steps', function() {
    function completedWithNotRequired() {
      var data = fixture('COMPLETED');
      data.stepExecutions = [
        { id: 1, stepName: 'ADDRESS_VALIDATION', stepStatus: 'SUCCESS' },
        { id: 2, stepName: 'CREATE_CONTACT', stepStatus: 'NOT_REQUIRED' },
        { id: 3, stepName: 'CREATE_CUSTOMER', stepStatus: 'COMPLETED' },
        { id: 4, stepName: 'CREATE_SITE', stepStatus: 'NOT_REQUIRED' }
      ];
      data.errorDetails = [];
      return data;
    }

    it('shows Not required steps as steps but leaves them out of the progress: Success plus Not required is completed', function() {
      var page = start({ data: completedWithNotRequired() });
      expect(scope.journey.status).toBe('success');
      expect(page.querySelector('.qm-journey-status').textContent).toContain('All 2 steps completed (2 not required)');
      expect(page.querySelector('.qm-ring').getAttribute('aria-label')).toBe('2 of 2 steps finished');
      expect(page.querySelector('.qm-ring span').textContent).toBe('100%');
      scope.setTab('processing'); root.$digest();
      var rows = Array.prototype.map.call(page.querySelectorAll('#detail-panel-processing .qm-steprow:not(.qm-steprow-orphans)'), function(node) {
        return node.querySelector('.qm-steprow-name').textContent.trim() + ' ' + (node.querySelector('.badge') ? node.querySelector('.badge').textContent.trim() : '');
      });
      expect(rows).toEqual(['ADDRESS_VALIDATION Success', 'CREATE_CUSTOMER Success', 'CREATE_CONTACT Not required', 'CREATE_SITE Not required']);
      expect(page.querySelectorAll('#detail-panel-processing .qm-steprow.is-notrequired').length).toBe(2);
      expect(page.querySelector('.qm-journey-counts .is-notrequired').textContent).toMatch(/2\s+not required/);
    });

    it('lists the Not required steps in the Processing tab too', function() {
      var page = start({ data: completedWithNotRequired() });
      scope.setTab('processing'); root.$digest();
      var rows = Array.prototype.map.call(page.querySelectorAll('#detail-panel-processing .qm-steprow'), function(row) { return row.textContent.replace(/\s+/g, ' '); });
      expect(rows.length).toBe(4);
      expect(rows.filter(function(text) { return text.indexOf('Not required') !== -1; }).length).toBe(2);
    });
  });

  describe('the step counts as filters', function() {
    it('turns each count in the summary card into a button that opens the coloured tiles showing only those steps', function() {
      var page = start();
      var chips = page.querySelectorAll('.qm-journey-counts li button');
      expect(Array.prototype.map.call(chips, function(b) { return b.textContent.replace(/\s+/g, ' ').trim(); })).toEqual(['2 success', '1 failed', '2 pending']);
      expect(page.querySelector('.qm-showall')).toBeNull();
      click(page.querySelector('.qm-journey-counts .is-pending button'));
      expect(page.querySelector('#journey-steps').classList.contains('is-open')).toBe(true);
      expect(Array.prototype.map.call(page.querySelectorAll('#journey-steps .qm-step .qm-step-name'), function(n) { return n.textContent.trim(); })).toEqual(['ADD_SITE', 'CONTRACT_GENERATION']);
      scope.setTab('processing'); root.$digest();
      expect(rowNames(page)).toEqual(['ADD_SITE', 'CONTRACT_GENERATION']);
      expect(page.querySelector('.qm-journey-counts .is-pending button').getAttribute('aria-pressed')).toBe('true');
      expect(page.querySelector('.qm-journey-counts .is-success button').getAttribute('aria-pressed')).toBe('false');
      expect(page.querySelector('.qm-showall').textContent).toContain('Show all 5');
    });

    it('brings every step back from the card\'s Show all button, the tab\'s All button, or a second click on the same count', function() {
      var page = start();
      click(page.querySelector('.qm-journey-counts .is-failure button'));
      scope.setTab('processing'); root.$digest();
      expect(rowNames(page)).toEqual(['CREATE_PROPOSAL']);
      click(page.querySelector('.qm-showall'));
      expect(rowNames(page).length).toBe(5);
      expect(page.querySelector('.qm-showall')).toBeNull();
      click(page.querySelector('.qm-journey-counts .is-failure button'));
      click(page.querySelector('#detail-panel-processing .qm-stepchip'));  // the All button
      expect(rowNames(page).length).toBe(5);
      click(page.querySelector('.qm-journey-counts .is-failure button'));
      click(page.querySelector('.qm-journey-counts .is-failure button'));
      expect(rowNames(page).length).toBe(5);
    });

    it('has its own row of counts in the tab and an All button, sharing the same pick', function() {
      var page = start();
      scope.setTab('processing'); root.$digest();
      var all = page.querySelector('#detail-panel-processing .qm-stepchip');
      expect(all.textContent.replace(/\s+/g, ' ').trim()).toBe('5 all');
      expect(all.getAttribute('aria-pressed')).toBe('true');
      click(page.querySelector('#detail-panel-processing .qm-stepchip.is-success'));
      expect(rowNames(page)).toEqual(['ADDRESS_VALIDATION', 'CREATE_CONTACT']);
      expect(all.getAttribute('aria-pressed')).toBe('false');
      expect(page.querySelector('.qm-journey-counts .is-success button').getAttribute('aria-pressed')).toBe('true');
    });

    it('is lifted by Escape, a click on blank space (also inside the card or the tab), the Reload button and a new load, but not by a click on a button or inside the step list', function() {
      var page = start();
      document.body.appendChild(page);
      function pick() { scope.ui.stepFocus = 'failure'; scope.activeTab = 'processing'; root.$digest(); }
      pick();
      click(page.querySelector('.qm-steplist'));
      click(page.querySelector('.qm-tabset'));
      expect(scope.ui.stepFocus).toBe('failure');       // none of those lifts it
      click(page.querySelector('.qm-journey .qm-journey-title'));
      expect(scope.ui.stepFocus).toBe('');             // blank space inside the card does
      pick();
      click(document.body);
      expect(scope.ui.stepFocus).toBe('');
      pick();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); root.$digest();
      expect(scope.ui.stepFocus).toBe('');
      pick();
      scope.loadQuote(); root.$digest();
      expect(scope.ui.stepFocus).toBe('');
      page.remove();
    });

    it('is never kept in the address', function() {
      var page = start();
      click(page.querySelector('.qm-journey-counts .is-failure button'));
      expect(window.location.hash).not.toMatch(/stepFocus|failure/);
    });
  });

  describe('the Processing tab without repeated information', function() {
    it('has no hint line, no Monitoring card when there is no monitoring data, and no Scope column repeating QUOTE', function() {
      var page = start();
      scope.setTab('processing'); scope.$root.$digest();
      var panel = page.querySelector('#detail-panel-processing');
      expect(panel.textContent).not.toMatch(/listed first|Not available|Monitoring/);
      expect(panel.querySelector('.qm-monitor')).toBeNull();
      var scopes = Array.prototype.map.call(panel.querySelectorAll('.qm-steprow-scope'), function(n) { return n.textContent.trim(); });
      expect(scopes.every(function(text) { return !/^Quote$/i.test(text); })).toBe(true);
      expect(panel.textContent).not.toMatch(/\bQUOTE\b/);
      // A pending step carries no badge (the grey number and the "pending" count say it); only steps that have moved show one.
      expect(panel.querySelectorAll('.qm-steprow.is-pending .badge').length).toBe(0);
      expect(panel.querySelectorAll('.qm-steprow.is-failure .badge').length).toBe(1);
    });

    it('shows the Monitoring facts that have a value, in one line, and nothing for the ones that are empty', function() {
      var page = start();
      scope.monitoring = { pollingStatus: 'POLLING', sqoStatus: null, attemptCount: 2, maxRetries: 5, isCompleted: false };
      scope.setTab('processing'); scope.$root.$digest();
      var facts = Array.prototype.map.call(page.querySelectorAll('.qm-monitor-fact'), function(n) { return n.textContent.replace(/\s+/g, ' ').trim(); });
      expect(facts).toEqual(['Polling status POLLING', 'Attempts 2 of 5', 'Completed No']);
    });

    it('says how long a finished step took, and shows nothing for a step that has not run', function() {
      start();
      var step = function(a, b) { return { startedAt: a, completedAt: b }; };
      expect(scope.stepDuration(step('2026-10-30T16:20:11', '2026-10-30T16:20:41'))).toBe('30 s');
      expect(scope.stepDuration(step('2026-10-30T16:20:11', '2026-10-30T16:25:11'))).toBe('5 min');
      expect(scope.stepDuration(step('2026-10-30T16:00:00', '2026-10-30T18:00:00'))).toBe('2 h');
      expect(scope.stepDuration(step(null, null))).toBe('');
      expect(scope.stepDuration(step('2026-10-30T16:20:11', null))).toBe('');
      expect(scope.stepDuration(step('2026-10-30T16:25:11', '2026-10-30T16:20:11'))).toBe('');
    });
  });

  describe('quote header', function() {
    it('shows the name, state, IDs, facts and counts in a light header with the actions beside the title', function() {
      var page = start();
      var head = page.querySelector('.qm-quote-head');
      expect(head).not.toBeNull();
      expect(page.querySelector('.qm-detail-hero')).toBeNull();
      expect(head.querySelector('#quote-detail-heading')).not.toBeNull();
      expect(head.querySelector('.badge').textContent.trim()).toBe('Failed');
      expect(head.querySelector('.qm-id-chip code').textContent).toBe('PARTNER-QUOTE-1-SYNTHETIC');
      var facts = Array.prototype.map.call(head.querySelectorAll('.qm-quote-fact dt'), function(dt) { return dt.textContent; });
      expect(facts).toEqual(['External ID', 'Support ticket', 'Created by', 'Created at', 'Completed at']);
      expect(head.querySelector('.qm-quote-head-actions #mark-completed')).not.toBeNull();
      expect(head.querySelector('.qm-quote-head-actions .btn-primary').textContent).toContain('Mark completed');
      expect(head.querySelector('.qm-quote-head-actions #retry-quote')).not.toBeNull();
    });

    it('keeps the "Stopped at" line when a step failed but the quote itself is not failed', function() {
      var page = start({ data: fixture('IN_PROGRESS') });
      expect(page.querySelector('.qm-spotlight')).toBeNull();
      expect(page.querySelector('.qm-journey-status').textContent).toContain('Stopped at CREATE_PROPOSAL');
    });

    it('does not repeat the tab counts as a row of chips under the header', function() {
      expect(start({ data: fixture() }).querySelector('.qm-quote-counts')).toBeNull();
    });

    it('hides Mark completed when the quote is not failed', function() {
      var page = start({ data: fixture('COMPLETED') });
      expect(page.querySelector('#mark-completed')).toBeNull();
      expect(page.querySelector('#retry-quote')).toBeNull();
      expect(page.querySelector('.qm-quote-head .badge').textContent.trim()).toBe('Completed');
    });
  });

  describe('copy confirmation and context chip', function() {
    it('confirms a copied ID with a check mark for a moment', function() {
      var page = start();
      if (!(navigator.clipboard && navigator.clipboard.writeText)) { pending('Clipboard API unavailable in this browser.'); }
      spyOn(navigator.clipboard, 'writeText').and.returnValue(q.resolve());
      var cell = page.querySelector('.qm-id-cell:not(.is-empty)');
      var value = cell.querySelector('code').textContent;
      angular.element(cell.querySelector('.qm-copy-btn')).triggerHandler('click');
      root.$digest();
      expect(scope.isCopied(value)).toBe(true);
      expect(cell.classList.contains('is-copied')).toBe(true);
      expect(cell.querySelector('.bi-check2')).not.toBeNull();
      timeout.flush(1800);
      expect(scope.isCopied(value)).toBe(false);
      expect(cell.classList.contains('is-copied')).toBe(false);
      expect(scope.isCopied('')).toBe(false);
    });

    it('shows the quote identity in the tab bar only once the header has scrolled away', function() {
      var page = start();
      expect(page.querySelector('.qm-tab-context')).toBeNull();
      scope.ui.compact = true;
      root.$digest();
      var chip = page.querySelector('.qm-tab-context');
      expect(chip.textContent).toContain('EXT-SYNTHETIC');
      expect(chip.textContent).toContain('Failed');
      scope.ui.compact = false;
      root.$digest();
      expect(page.querySelector('.qm-tab-context')).toBeNull();
    });
  });

  describe('when retry is not enabled (default)', function() {
    it('shows one disabled Retry button for the quote, with no "Coming soon" label, none on steps or errors, and never calls the API', function() {
      var page = start();
      expect(scope.retryEnabled).toBe(false);
      var retry = page.querySelector('#retry-quote');
      expect(retry.disabled).toBe(true);
      expect(retry.textContent.trim()).toBe('Retry');
      expect(page.querySelector('.qm-retry-wrap').getAttribute('title')).toBe('Coming soon');
      expect(page.querySelector('.qm-retry-wrap').textContent).not.toContain('Coming soon');
      expect(page.querySelector('#spotlight-retry')).toBeNull();
      scope.setTab('processing'); root.$digest();
      expect(Array.prototype.every.call(page.querySelectorAll('#detail-panel-processing button'), function(b) { return /qm-stepchip|qm-steprow-errs|qm-link-pill/.test(b.className); })).toBe(true);
      expect(page.querySelector('#detail-panel-processing table')).toBeNull(); // a list of steps, with no column that repeats QUOTE on every row
      expect(page.querySelector('#detail-panel-processing .qm-error-retry, #detail-panel-processing .qm-steprow button.btn')).toBeNull();
      scope.openRetryDialog(); root.$digest();
      angular.element(retry).triggerHandler('click'); root.$digest();
      expect(scope.retry.open).toBe(false);
      expect(service.retryQuote).not.toHaveBeenCalled();
    });

    it('is hidden from users who cannot update quotes', function() {
      expect(start({ canUpdate: false }).querySelector('#retry-quote')).toBeNull();
    });
  });

  describe('when retry is enabled', function() {
    it('enables the quote Retry button only for a failed quote the user can update', function() {
      var page = start({ retryEnabled: true });
      expect(page.querySelector('#retry-quote').disabled).toBe(false);
      expect(scope.retryTitle()).toBe('Retry this quote');
      scope.canUpdateQuotes = false;
      expect(scope.canRetry()).toBe(false);
      scope.canUpdateQuotes = true;
      expect(scope.canRetry()).toBe(true);
      scope.completionSucceeded = true;
      expect(scope.canRetry()).toBe(false);
    });

    it('confirms in a dialog that lists the failed steps, with focus management', function() {
      var page = start({ retryEnabled: true });
      var trigger = page.querySelector('#retry-quote');
      trigger.focus();
      angular.element(trigger).triggerHandler('click');
      root.$digest(); flushFocus();
      var dialog = document.getElementById('retry-dialog');
      expect(dialog.getAttribute('role')).toBe('dialog');
      expect(dialog.textContent).toContain('Retry this quote?');
      expect(dialog.textContent).toContain('PARTNER-QUOTE-1-SYNTHETIC');
      expect(dialog.querySelectorAll('.qm-complete-steps li').length).toBe(1);
      expect(dialog.querySelector('.qm-complete-steps').getAttribute('tabindex')).toBe('0');
      expect(dialog.querySelector('.qm-complete-steps').textContent).toContain('CREATE_PROPOSAL');
      expect(document.activeElement.id).toBe('retry-confirm');
      scope.retryDialogKeydown(key('Tab')); // confirm is last: wraps to the first stop, the failed-step list (it scrolls)
      expect(document.activeElement).toBe(dialog.querySelector('.qm-complete-steps'));
      scope.retryDialogKeydown(key('Tab', true)); // first: wraps to last
      expect(document.activeElement.id).toBe('retry-confirm');
      var escape = key('Escape');
      scope.retryDialogKeydown(escape); root.$digest(); flushFocus();
      expect(escape.preventDefault).toHaveBeenCalled();
      expect(scope.retry.open).toBe(false);
      expect(document.getElementById('retry-dialog')).toBeNull();
      expect(document.activeElement).toBe(trigger);
      expect(service.retryQuote).not.toHaveBeenCalled();
    });

    it('sends one retry request for the quote even on double submit, then confirms and reloads the quote', function() {
      var page = start({ retryEnabled: true });
      scope.openRetryDialog(); root.$digest();
      scope.submitRetry(); scope.submitRetry(); root.$digest();
      expect(service.retryQuote).toHaveBeenCalledTimes(1);
      expect(service.retryQuote).toHaveBeenCalledWith('PARTNER-QUOTE-1-SYNTHETIC');
      expect(document.getElementById('retry-confirm').disabled).toBe(true);
      expect(document.getElementById('retry-confirm').textContent).toContain('Requesting');
      retries[0].resolve({ status: 202 }); root.$digest();
      expect(scope.retry.open).toBe(false);
      expect(scope.copyFeedback).toBe('Retry requested for this quote.');
      expect(service.getQuote).toHaveBeenCalledTimes(2);
      expect(scope.retryRequested).toBe(true);
      expect(scope.canRetry()).toBe(false);
      expect(scope.retryTitle()).toBe('Retry requested');
      loads[1].resolve({ data: fixture() }); root.$digest();
      expect(page.querySelector('#retry-quote').disabled).toBe(true);
      expect(page.querySelector('#retry-quote').textContent.trim()).toBe('Retry requested');
      timeout.flush(3500);
      expect(scope.copyFeedback).toBe('');
    });

    it('cannot be cancelled while the request is in flight', function() {
      start({ retryEnabled: true });
      scope.openRetryDialog(); root.$digest();
      scope.submitRetry(); root.$digest();
      scope.closeRetryDialog(); root.$digest();
      expect(scope.retry.open).toBe(true);
    });

    [
      [403, null, 'You are not allowed to retry this quote.', false],
      [404, null, 'This quote was not found. Reload the quote and try again.', false],
      [409, null, 'This quote is no longer failed or is already being retried.', true],
      [501, { code: 'RETRY_NOT_AVAILABLE', message: 'Quote retry is not available yet.' }, 'Retry is not available yet.', false],
      [0, null, 'Cannot reach the Quote Management server. Check your connection and try again.', false],
      [502, { code: 'UPSTREAM_FAILED', message: 'QuoteData is unavailable.', trackingId: 'TRACE-RETRY' }, 'QuoteData is unavailable.', false],
      [500, null, 'Unable to retry this quote.', false]
    ].forEach(function(entry) {
      it('explains a ' + entry[0] + ' retry failure and allows another attempt', function() {
        start({ retryEnabled: true });
        scope.openRetryDialog(); root.$digest();
        scope.submitRetry(); root.$digest();
        retries[0].reject({ status: entry[0], data: entry[1], headers: function() { return null; }, config: { headers: { trackingId: 'TRACE-CLIENT' } } });
        root.$digest();
        expect(scope.retry.error).toBe(entry[2]);
        expect(scope.retry.open).toBe(true);
        expect(scope.retry.submitting).toBe(false);
        expect(scope.retry.trackingId).toBe(entry[1] && entry[1].trackingId || 'TRACE-CLIENT');
        expect(document.getElementById('retry-dialog').textContent).toContain(entry[2]);
        expect(service.getQuote).toHaveBeenCalledTimes(entry[3] ? 2 : 1);
        expect(scope.retryRequested).toBe(false);
        if (!entry[3]) {
          scope.submitRetry(); root.$digest();
          expect(service.retryQuote).toHaveBeenCalledTimes(2);
        }
      });
    });
  });

  describe('Mark completed', function() {
    function withNotRequired() {
      var data = fixture();
      data.stepExecutions.push({ id: 11, stepName: 'ADD_PROMOTION', stepStatus: 'Not Required' });
      return data;
    }

    it('lists every step with what it becomes, leaving Not required steps out, and sends them with their primary ids', function() {
      var page = start({ data: withNotRequired() });
      angular.element(page.querySelector('#mark-completed')).triggerHandler('click');
      root.$digest(); flushFocus();
      var dialog = document.getElementById('complete-dialog');
      expect(dialog.querySelector('#complete-comment')).not.toBeNull();
      expect(dialog.querySelector('label[for="complete-comment"]').textContent.trim()).toBe('Comment');
      expect(dialog.textContent).toContain('5 steps and the quote itself will be set to Completed.');
      expect(dialog.querySelectorAll('.qm-complete-steps li').length).toBe(5);
      expect(dialog.querySelector('.qm-complete-steps').getAttribute('tabindex')).toBe('0'); // a long list scrolls, so the keyboard must reach it
      expect(dialog.textContent).toContain('1 Not required step is left as they are');
      expect(document.activeElement.id).toBe('complete-comment');
      expect(scope.canSubmitComplete()).toBe(true);
      scope.submitComplete(); scope.submitComplete(); root.$digest();
      expect(service.completeQuote).toHaveBeenCalledTimes(1);
      var call = service.completeQuote.calls.mostRecent().args;
      expect(call[0]).toBe('PARTNER-QUOTE-1-SYNTHETIC');
      expect(call[2]).toBe('');
      expect(call[1].map(function(step) { return step.id + ':' + step.stepName; }).sort()).toEqual(
        ['1:ADDRESS_VALIDATION', '2:CREATE_CONTACT', '5:CREATE_PROPOSAL', '6:ADD_SITE', '9:CONTRACT_GENERATION']);
    });

    it('has an optional comment that is trimmed, sent with the completion and counted', function() {
      start();
      scope.openCompleteDialog(); root.$digest();
      var box = document.getElementById('complete-comment');
      box.value = '  Fixed the address in Amdocs  ';
      angular.element(box).triggerHandler('input'); root.$digest();
      expect(scope.completeForm.comment).toBe('Fixed the address in Amdocs'); // the input already trims
      expect(document.getElementById('complete-dialog').textContent).toContain('27 / 1000');
      expect(scope.canSubmitComplete()).toBe(true);
      scope.submitComplete(); root.$digest();
      expect(service.completeQuote.calls.mostRecent().args[2]).toBe('Fixed the address in Amdocs');
      expect(document.getElementById('complete-comment').readOnly).toBe(true);
    });

    it('does not allow a comment of more than 1000 characters and clears it when the dialog closes', function() {
      start();
      scope.openCompleteDialog(); root.$digest();
      scope.completeForm.comment = new Array(1002).join('x');
      expect(scope.canSubmitComplete()).toBe(false);
      scope.completeForm.comment = '   ';
      expect(scope.canSubmitComplete()).toBe(true);
      scope.completeForm.comment = 'Synthetic comment';
      scope.closeCompleteDialog(); root.$digest();
      expect(scope.completeForm.comment).toBe('');
      scope.openCompleteDialog(); root.$digest();
      expect(document.getElementById('complete-comment').value).toBe('');
    });

    it('turns numeric-string ids into numbers and reloads the quote after a success', function() {
      var data = fixture();
      data.stepExecutions.forEach(function(step) { step.id = String(step.id); });
      start({ data: data });
      scope.openCompleteDialog(); root.$digest();
      scope.submitComplete(); root.$digest();
      expect(service.completeQuote.calls.mostRecent().args[1].map(function(step) { return step.id; }).sort(function(a, b) { return a - b; })).toEqual([1, 2, 5, 6, 9]);
      completions[0].resolve({ status: 200 }); root.$digest();
      expect(scope.completionSucceeded).toBe(true);
      expect(scope.completionNotice).toBe('Quote marked Completed. All its steps were set to Completed.');
      expect(scope.completeDialogOpen).toBe(false);
      expect(service.getQuote).toHaveBeenCalledTimes(2);
      expect(scope.isFailed()).toBe(false);
    });

    it('blocks completion and says why when QuoteData sent a step without a usable id or name', function() {
      var data = fixture();
      delete data.stepExecutions[3].id;
      start({ data: data });
      scope.openCompleteDialog(); root.$digest();
      expect(scope.canSubmitComplete()).toBe(false);
      expect(document.getElementById('complete-dialog').textContent).toContain('1 step came without a usable id from QuoteData');
      expect(document.getElementById('complete-confirm').disabled).toBe(true);
      scope.submitComplete(); root.$digest();
      expect(service.completeQuote).not.toHaveBeenCalled();
    });

    it('blocks completion when two steps share an id', function() {
      var duplicate = fixture(); duplicate.stepExecutions[1].id = 1;
      start({ data: duplicate });
      scope.openCompleteDialog(); root.$digest();
      expect(scope.completeContext.plan.blocked.length).toBe(1);
      expect(scope.canSubmitComplete()).toBe(false);
    });

    it('blocks completion for a step without a name', function() {
      var nameless = fixture(); nameless.stepExecutions[0].stepName = '   ';
      start({ data: nameless });
      scope.openCompleteDialog(); root.$digest();
      expect(scope.completeContext.plan.blocked.length).toBe(1);
      expect(scope.canSubmitComplete()).toBe(false);
    });

    it('blocks completion for more than 500 steps', function() {
      var big = fixture();
      big.stepExecutions = [];
      for (var i = 1; i <= 501; i++) big.stepExecutions.push({ id: i, stepName: 'STEP_' + i, stepStatus: 'PENDING' });
      start({ data: big });
      scope.openCompleteDialog(); root.$digest();
      expect(scope.completeContext.plan.tooMany).toBe(true);
      expect(scope.canSubmitComplete()).toBe(false);
      expect(document.getElementById('complete-dialog').textContent).toContain('too many steps');
    });

    it('completes a failed quote whose steps list is empty, with an empty list', function() {
      var data = fixture(); data.stepExecutions = [];
      start({ data: data });
      scope.openCompleteDialog(); root.$digest();
      expect(scope.canSubmitComplete()).toBe(true);
      scope.submitComplete(); root.$digest();
      expect(service.completeQuote).toHaveBeenCalledWith('PARTNER-QUOTE-1-SYNTHETIC', [], '');
    });

    [
      [403, null, 'You are not allowed to complete this quote.', false],
      [404, null, 'This quote was not found. Reload the quote and try again.', false],
      [409, null, 'This quote changed while you were working on it. Reload it and try again.', true],
      [0, null, 'Cannot reach the Quote Management server. Check your connection and try again.', false],
      [400, { code: 'INVALID_REQUEST', message: 'The request is not valid.' }, 'The request is not valid.', false],
      [500, null, 'Unable to complete this quote.', false]
    ].forEach(function(entry) {
      it('explains a ' + entry[0] + ' completion failure and keeps the quote failed', function() {
        start();
        scope.openCompleteDialog(); root.$digest();
        scope.submitComplete(); root.$digest();
        completions[0].reject({ status: entry[0], data: entry[1], headers: function() { return null; }, config: { headers: { trackingId: 'TRACE-CLIENT' } } });
        root.$digest();
        expect(scope.completeError).toBe(entry[2]);
        expect(scope.completeDialogOpen).toBe(true);
        expect(scope.completeSubmitting).toBe(false);
        expect(scope.completionSucceeded).toBeFalsy();
        expect(scope.completeTrackingId).toBe('TRACE-CLIENT');
        expect(service.getQuote).toHaveBeenCalledTimes(entry[3] ? 2 : 1);
      });
    });
  });
});
