import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { harvestPayload, tokenStore, normalizeHandle } = require('../page-bridge.js');

test('normalizes channel handles from URLs and raw strings', () => {
  assert.equal(normalizeHandle('/@SomeChannel/videos'), '@somechannel');
  assert.equal(normalizeHandle('@TestHandle'), '@testhandle');
  assert.equal(normalizeHandle('/channel/UC12345'), '');
});

test('harvests feedbackToken from legacy videoRenderer payload', () => {
  tokenStore.byVideoId.clear();
  tokenStore.byChannelId.clear();
  tokenStore.byChannelHandle.clear();

  const payload = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                videoRenderer: {
                  videoId: 'abc123legacy',
                  ownerText: {
                    runs: [
                      {
                        text: 'Legacy Creator',
                        navigationEndpoint: {
                          browseEndpoint: {
                            browseId: 'UClegacyChannel1',
                            canonicalBaseUrl: '/@LegacyCreator'
                          }
                        }
                      }
                    ]
                  },
                  menu: {
                    menuRenderer: {
                      items: [
                        {
                          menuServiceItemRenderer: {
                            text: { runs: [{ text: 'Not interested' }] },
                            serviceEndpoint: { feedbackEndpoint: { feedbackToken: 'WRONG_TOKEN' } }
                          }
                        },
                        {
                          menuServiceItemRenderer: {
                            text: { runs: [{ text: "Don't recommend channel" }] },
                            serviceEndpoint: { feedbackEndpoint: { feedbackToken: 'LEGACY_DRC_TOKEN' } }
                          }
                        }
                      ]
                    }
                  }
                }
              }
            ]
          }
        }
      }
    }
  };

  const harvested = harvestPayload(payload);
  assert.equal(harvested.length, 1);
  assert.equal(harvested[0].token, 'LEGACY_DRC_TOKEN');
  assert.equal(harvested[0].videoId, 'abc123legacy');
  assert.equal(harvested[0].channelId, 'UClegacyChannel1');
  assert.equal(harvested[0].channelHandle, '@legacycreator');
  assert.equal(tokenStore.byVideoId.get('abc123legacy')?.token, 'LEGACY_DRC_TOKEN');
  assert.equal(tokenStore.byChannelId.get('UClegacyChannel1')?.token, 'LEGACY_DRC_TOKEN');
  assert.equal(tokenStore.byChannelHandle.get('@legacycreator')?.token, 'LEGACY_DRC_TOKEN');
});

test('harvests feedbackToken from modern lockupViewModel / listItemViewModel payload', () => {
  tokenStore.byVideoId.clear();
  tokenStore.byChannelId.clear();
  tokenStore.byChannelHandle.clear();

  const payload = {
    onResponseReceivedActions: [
      {
        appendContinuationItemsAction: {
          continuationItems: [
            {
              lockupViewModel: {
                contentId: 'xyz789modern',
                metadata: {
                  lockupMetadataViewModel: {
                    image: {
                      decoratedAvatarViewModel: {
                        rendererContext: {
                          commandContext: {
                            onTap: {
                              innertubeCommand: {
                                browseEndpoint: {
                                  browseId: 'UCmodernChannel2',
                                  canonicalBaseUrl: '/@ModernChannel'
                                }
                              }
                            }
                          }
                        }
                      }
                    },
                    metadata: {
                      contentMetadataViewModel: {
                        metadataRows: [
                          {
                            metadataParts: [{ text: { content: 'Modern Channel' } }]
                          }
                        ]
                      }
                    },
                    menuButton: {
                      buttonViewModel: {
                        onTap: {
                          innertubeCommand: {
                            showSheetCommand: {
                              panelLoadingStrategy: {
                                inlineContent: {
                                  sheetViewModel: {
                                    content: {
                                      listViewModel: {
                                        listItems: [
                                          {
                                            listItemViewModel: {
                                              title: { content: "Don't recommend channel" },
                                              leadingImage: {
                                                sources: [{ clientResource: { imageName: 'REMOVE' } }]
                                              },
                                              rendererContext: {
                                                commandContext: {
                                                  onTap: {
                                                    innertubeCommand: {
                                                      feedbackEndpoint: {
                                                        feedbackToken: 'MODERN_DRC_TOKEN'
                                                      }
                                                    }
                                                  }
                                                }
                                              }
                                            }
                                          }
                                        ]
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          ]
        }
      }
    ]
  };

  const harvested = harvestPayload(payload);
  assert.equal(harvested.length, 1);
  assert.equal(harvested[0].token, 'MODERN_DRC_TOKEN');
  assert.equal(harvested[0].videoId, 'xyz789modern');
  assert.equal(harvested[0].channelId, 'UCmodernChannel2');
  assert.equal(harvested[0].channelHandle, '@modernchannel');
  assert.equal(tokenStore.byVideoId.get('xyz789modern')?.token, 'MODERN_DRC_TOKEN');
  assert.equal(tokenStore.byChannelId.get('UCmodernChannel2')?.token, 'MODERN_DRC_TOKEN');
  assert.equal(tokenStore.byChannelHandle.get('@modernchannel')?.token, 'MODERN_DRC_TOKEN');
});
