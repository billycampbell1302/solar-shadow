.class public Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;
.super Ljava/lang/Object;
.source "r8-map-id-ef78c9a9df7475e0fdbce3ce31a6e86231b5ccbf0059b6270d6effeeba07ec9d"


# static fields
.field public static final ACTION_DEV_SERVICES:Ljava/lang/String; = "dev_services"

.field public static final ACTION_DEV_SERVICES_SYN:Ljava/lang/String; = "dev_services_syn"

.field public static final ACTION_DS_DELTA:Ljava/lang/String; = "ds_delta"

.field public static final ACTION_REQUEST_RESULT_GET:Ljava/lang/String; = "request_result_get"

.field public static final ACTION_REQUEST_RESULT_PUSH:Ljava/lang/String; = "request_result_push"

.field public static final ACTION_SMART_SHORTCUT:Ljava/lang/String; = "smart_shortcut"

.field public static final ACTION_THINGS_GET:Ljava/lang/String; = "things_get"

.field public static final CATEGORY_CLOUD_INTERACTION_TRACKING:Ljava/lang/String; = "cloudInteractionTracking"

.field public static final DELETE:Ljava/lang/String; = "DELETE"

.field private static final DELIMITER:Ljava/lang/String; = "#"

.field public static final GET:Ljava/lang/String; = "GET"

.field private static INSTANCE:Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager; = null

.field private static final NO_REQUEST_PARAMS:Ljava/lang/String; = "nullOrEmpty#nullOrEmpty#nullOrEmpty#nullOrEmpty"

.field private static final PARAM_NULL_OR_EMPTY:Ljava/lang/String; = "nullOrEmpty"

.field public static final PATCH:Ljava/lang/String; = "PATCH"

.field public static final POST:Ljava/lang/String; = "POST"

.field public static final PUT:Ljava/lang/String; = "PUT"

.field public static final TEMPLATE_REQUEST_RESULT:Ljava/lang/String; = "/v1/requests/{requestId}"

.field public static final TEMPLATE_SERVICES:Ljava/lang/String; = "/v1/things/{thingName}/services"

.field public static final TEMPLATE_SERVICES_SYNC:Ljava/lang/String; = "/v1/things/{thingName}/services-sync"

.field public static final TEMPLATE_SHADOWS:Ljava/lang/String; = "/v1/things/{thingName}/shadows"

.field public static final TEMPLATE_SMARTS_EXEC:Ljava/lang/String; = "/v1/smarts/{smartId}/exec"

.field public static final V2_THINGS:Ljava/lang/String; = "v2/things"


# instance fields
.field private mDevServicesSynErrorCnt:Ljava/util/concurrent/atomic/AtomicInteger;

.field private mDevServicesSynSuccessTimeCost:Ljava/util/Map;
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "Ljava/util/Map<",
            "Ljava/lang/String;",
            "Ljava/util/ArrayList<",
            "Ljava/lang/Long;",
            ">;>;"
        }
    .end annotation
.end field

.field private mThingsGetErrorCnt:Ljava/util/concurrent/atomic/AtomicInteger;

.field private mThingsGetSuccessTimeCost:Ljava/util/Map;
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "Ljava/util/Map<",
            "Ljava/lang/String;",
            "Ljava/util/ArrayList<",
            "Ljava/lang/Long;",
            ">;>;"
        }
    .end annotation
.end field


# direct methods
.method static constructor <clinit>()V
    .registers 1

    .line 1
    new-instance v0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;

    .line 2
    .line 3
    invoke-direct {v0}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;-><init>()V

    .line 4
    .line 5
    .line 6
    sput-object v0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->INSTANCE:Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;

    .line 7
    .line 8
    return-void
.end method

.method private constructor <init>()V
    .registers 3

    .line 1
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    .line 2
    .line 3
    .line 4
    new-instance v0, Ljava/util/concurrent/ConcurrentHashMap;

    .line 5
    .line 6
    invoke-direct {v0}, Ljava/util/concurrent/ConcurrentHashMap;-><init>()V

    .line 7
    .line 8
    .line 9
    iput-object v0, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetSuccessTimeCost:Ljava/util/Map;

    .line 10
    .line 11
    new-instance v0, Ljava/util/concurrent/atomic/AtomicInteger;

    .line 12
    .line 13
    const/4 v1, 0x0

    .line 14
    invoke-direct {v0, v1}, Ljava/util/concurrent/atomic/AtomicInteger;-><init>(I)V

    .line 15
    .line 16
    .line 17
    iput-object v0, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetErrorCnt:Ljava/util/concurrent/atomic/AtomicInteger;

    .line 18
    .line 19
    new-instance v0, Ljava/util/concurrent/ConcurrentHashMap;

    .line 20
    .line 21
    invoke-direct {v0}, Ljava/util/concurrent/ConcurrentHashMap;-><init>()V

    .line 22
    .line 23
    .line 24
    iput-object v0, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynSuccessTimeCost:Ljava/util/Map;

    .line 25
    .line 26
    new-instance v0, Ljava/util/concurrent/atomic/AtomicInteger;

    .line 27
    .line 28
    invoke-direct {v0, v1}, Ljava/util/concurrent/atomic/AtomicInteger;-><init>(I)V

    .line 29
    .line 30
    .line 31
    iput-object v0, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynErrorCnt:Ljava/util/concurrent/atomic/AtomicInteger;

    .line 32
    .line 33
    return-void
.end method

.method public static synthetic a(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;JLjava/lang/Boolean;)V
    .registers 8

    .line 1
    invoke-direct/range {p0 .. p7}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->lambda$addDevServicesSynSuccessTimeCost$1(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;JLjava/lang/Boolean;)V

    .line 2
    .line 3
    .line 4
    return-void
.end method

.method private aggregateDevServicesSynSuccessTimeCost()V
    .registers 15

    .line 1
    iget-object v1, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynSuccessTimeCost:Ljava/util/Map;

    .line 2
    .line 3
    monitor-enter v1

    .line 4
    :try_start_3
    iget-object v0, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynSuccessTimeCost:Ljava/util/Map;

    .line 5
    .line 6
    if-eqz v0, :cond_7c

    .line 7
    .line 8
    invoke-interface {v0}, Ljava/util/Map;->isEmpty()Z

    .line 9
    .line 10
    .line 11
    move-result v0

    .line 12
    if-nez v0, :cond_7c

    .line 13
    .line 14
    new-instance v0, Ljava/util/ArrayList;

    .line 15
    .line 16
    iget-object v2, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynSuccessTimeCost:Ljava/util/Map;

    .line 17
    .line 18
    invoke-interface {v2}, Ljava/util/Map;->entrySet()Ljava/util/Set;

    .line 19
    .line 20
    .line 21
    move-result-object v2

    .line 22
    invoke-direct {v0, v2}, Ljava/util/ArrayList;-><init>(Ljava/util/Collection;)V

    .line 23
    .line 24
    .line 25
    invoke-interface {v0}, Ljava/util/List;->iterator()Ljava/util/Iterator;

    .line 26
    .line 27
    .line 28
    move-result-object v0

    .line 29
    :goto_1c
    invoke-interface {v0}, Ljava/util/Iterator;->hasNext()Z

    .line 30
    .line 31
    .line 32
    move-result v2

    .line 33
    const/4 v3, 0x0

    .line 34
    if-eqz v2, :cond_70

    .line 35
    .line 36
    invoke-interface {v0}, Ljava/util/Iterator;->next()Ljava/lang/Object;

    .line 37
    .line 38
    .line 39
    move-result-object v2

    .line 40
    check-cast v2, Ljava/util/Map$Entry;

    .line 41
    .line 42
    if-eqz v2, :cond_6e

    .line 43
    .line 44
    invoke-interface {v2}, Ljava/util/Map$Entry;->getKey()Ljava/lang/Object;

    .line 45
    .line 46
    .line 47
    move-result-object v4

    .line 48
    check-cast v4, Ljava/lang/String;

    .line 49
    .line 50
    invoke-direct {p0, v4}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->parseRequestKey(Ljava/lang/String;)[Ljava/lang/String;

    .line 51
    .line 52
    .line 53
    move-result-object v4

    .line 54
    if-eqz v4, :cond_6e

    .line 55
    .line 56
    array-length v5, v4

    .line 57
    const/4 v6, 0x4

    .line 58
    if-ne v5, v6, :cond_6e

    .line 59
    .line 60
    aget-object v9, v4, v3

    .line 61
    .line 62
    const/4 v3, 0x1

    .line 63
    aget-object v10, v4, v3

    .line 64
    .line 65
    const/4 v3, 0x2

    .line 66
    aget-object v11, v4, v3

    .line 67
    .line 68
    const/4 v3, 0x3

    .line 69
    aget-object v12, v4, v3

    .line 70
    .line 71
    invoke-interface {v2}, Ljava/util/Map$Entry;->getValue()Ljava/lang/Object;

    .line 72
    .line 73
    .line 74
    move-result-object v2

    .line 75
    move-object v13, v2

    .line 76
    check-cast v13, Ljava/util/ArrayList;

    .line 77
    .line 78
    if-eqz v13, :cond_6e

    .line 79
    .line 80
    invoke-virtual {v13}, Ljava/util/ArrayList;->isEmpty()Z

    .line 81
    .line 82
    .line 83
    move-result v2

    .line 84
    if-nez v2, :cond_6e

    .line 85
    .line 86
    invoke-static {v13}, Lps1/r;->w0(Ljava/lang/Iterable;)Lps1/r;

    .line 87
    .line 88
    .line 89
    move-result-object v2

    .line 90
    const/16 v3, 0x3e8

    .line 91
    .line 92
    invoke-virtual {v2, v3}, Lps1/r;->f(I)Lps1/r;

    .line 93
    .line 94
    .line 95
    move-result-object v2

    .line 96
    new-instance v7, Lse1/b;
    :try_end_61
    .catchall {:try_start_3 .. :try_end_61} :catchall_6b

    .line 97
    .line 98
    move-object v8, p0

    .line 99
    :try_start_62
    invoke-direct/range {v7 .. v13}, Lse1/b;-><init>(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/util/ArrayList;)V

    .line 100
    .line 101
    .line 102
    invoke-virtual {v2, v7}, Lps1/r;->p1(Lts1/g;)Lio/reactivex/disposables/b;

    .line 103
    .line 104
    .line 105
    goto :goto_1c

    .line 106
    :catchall_69
    move-exception v0

    .line 107
    goto :goto_7f

    .line 108
    :catchall_6b
    move-exception v0

    .line 109
    move-object v8, p0

    .line 110
    goto :goto_7f

    .line 111
    :cond_6e
    move-object v8, p0

    .line 112
    goto :goto_1c

    .line 113
    :cond_70
    move-object v8, p0

    .line 114
    iget-object v0, v8, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynSuccessTimeCost:Ljava/util/Map;

    .line 115
    .line 116
    invoke-interface {v0}, Ljava/util/Map;->clear()V

    .line 117
    .line 118
    .line 119
    iget-object v0, v8, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynErrorCnt:Ljava/util/concurrent/atomic/AtomicInteger;

    .line 120
    .line 121
    invoke-virtual {v0, v3}, Ljava/util/concurrent/atomic/AtomicInteger;->set(I)V

    .line 122
    .line 123
    .line 124
    goto :goto_7d

    .line 125
    :cond_7c
    move-object v8, p0

    .line 126
    :goto_7d
    monitor-exit v1

    .line 127
    return-void

    .line 128
    :goto_7f
    monitor-exit v1
    :try_end_80
    .catchall {:try_start_62 .. :try_end_80} :catchall_69

    .line 129
    throw v0
.end method

.method private aggregateThingsGetSuccessTimeCost()V
    .registers 14

    .line 1
    iget-object v1, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetSuccessTimeCost:Ljava/util/Map;

    .line 2
    .line 3
    monitor-enter v1

    .line 4
    :try_start_3
    iget-object v0, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetSuccessTimeCost:Ljava/util/Map;

    .line 5
    .line 6
    if-eqz v0, :cond_7b

    .line 7
    .line 8
    invoke-interface {v0}, Ljava/util/Map;->isEmpty()Z

    .line 9
    .line 10
    .line 11
    move-result v0

    .line 12
    if-nez v0, :cond_7b

    .line 13
    .line 14
    new-instance v0, Ljava/util/ArrayList;

    .line 15
    .line 16
    iget-object v2, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetSuccessTimeCost:Ljava/util/Map;

    .line 17
    .line 18
    invoke-interface {v2}, Ljava/util/Map;->entrySet()Ljava/util/Set;

    .line 19
    .line 20
    .line 21
    move-result-object v2

    .line 22
    invoke-direct {v0, v2}, Ljava/util/ArrayList;-><init>(Ljava/util/Collection;)V

    .line 23
    .line 24
    .line 25
    invoke-interface {v0}, Ljava/util/List;->iterator()Ljava/util/Iterator;

    .line 26
    .line 27
    .line 28
    move-result-object v0

    .line 29
    :goto_1c
    invoke-interface {v0}, Ljava/util/Iterator;->hasNext()Z

    .line 30
    .line 31
    .line 32
    move-result v2

    .line 33
    const/4 v3, 0x0

    .line 34
    if-eqz v2, :cond_6f

    .line 35
    .line 36
    invoke-interface {v0}, Ljava/util/Iterator;->next()Ljava/lang/Object;

    .line 37
    .line 38
    .line 39
    move-result-object v2

    .line 40
    check-cast v2, Ljava/util/Map$Entry;

    .line 41
    .line 42
    if-eqz v2, :cond_6d

    .line 43
    .line 44
    invoke-interface {v2}, Ljava/util/Map$Entry;->getKey()Ljava/lang/Object;

    .line 45
    .line 46
    .line 47
    move-result-object v4

    .line 48
    check-cast v4, Ljava/lang/String;

    .line 49
    .line 50
    invoke-direct {p0, v4}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->parseRequestKey(Ljava/lang/String;)[Ljava/lang/String;

    .line 51
    .line 52
    .line 53
    move-result-object v4

    .line 54
    if-eqz v4, :cond_6d

    .line 55
    .line 56
    array-length v5, v4

    .line 57
    const/4 v6, 0x4

    .line 58
    if-ne v5, v6, :cond_6d

    .line 59
    .line 60
    aget-object v9, v4, v3

    .line 61
    .line 62
    const/4 v3, 0x1

    .line 63
    aget-object v10, v4, v3

    .line 64
    .line 65
    const/4 v3, 0x2

    .line 66
    aget-object v11, v4, v3

    .line 67
    .line 68
    const/4 v3, 0x3

    .line 69
    aget-object v12, v4, v3

    .line 70
    .line 71
    invoke-interface {v2}, Ljava/util/Map$Entry;->getValue()Ljava/lang/Object;

    .line 72
    .line 73
    .line 74
    move-result-object v2

    .line 75
    check-cast v2, Ljava/util/ArrayList;

    .line 76
    .line 77
    if-eqz v2, :cond_6d

    .line 78
    .line 79
    invoke-virtual {v2}, Ljava/util/ArrayList;->isEmpty()Z

    .line 80
    .line 81
    .line 82
    move-result v3

    .line 83
    if-nez v3, :cond_6d

    .line 84
    .line 85
    invoke-static {v2}, Lps1/r;->w0(Ljava/lang/Iterable;)Lps1/r;

    .line 86
    .line 87
    .line 88
    move-result-object v2

    .line 89
    const/16 v3, 0x3e8

    .line 90
    .line 91
    invoke-virtual {v2, v3}, Lps1/r;->f(I)Lps1/r;

    .line 92
    .line 93
    .line 94
    move-result-object v2

    .line 95
    new-instance v7, Lse1/g;
    :try_end_60
    .catchall {:try_start_3 .. :try_end_60} :catchall_6a

    .line 96
    .line 97
    move-object v8, p0

    .line 98
    :try_start_61
    invoke-direct/range {v7 .. v12}, Lse1/g;-><init>(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)V

    .line 99
    .line 100
    .line 101
    invoke-virtual {v2, v7}, Lps1/r;->p1(Lts1/g;)Lio/reactivex/disposables/b;

    .line 102
    .line 103
    .line 104
    goto :goto_1c

    .line 105
    :catchall_68
    move-exception v0

    .line 106
    goto :goto_7e

    .line 107
    :catchall_6a
    move-exception v0

    .line 108
    move-object v8, p0

    .line 109
    goto :goto_7e

    .line 110
    :cond_6d
    move-object v8, p0

    .line 111
    goto :goto_1c

    .line 112
    :cond_6f
    move-object v8, p0

    .line 113
    iget-object v0, v8, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetSuccessTimeCost:Ljava/util/Map;

    .line 114
    .line 115
    invoke-interface {v0}, Ljava/util/Map;->clear()V

    .line 116
    .line 117
    .line 118
    iget-object v0, v8, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetErrorCnt:Ljava/util/concurrent/atomic/AtomicInteger;

    .line 119
    .line 120
    invoke-virtual {v0, v3}, Ljava/util/concurrent/atomic/AtomicInteger;->set(I)V

    .line 121
    .line 122
    .line 123
    goto :goto_7c

    .line 124
    :cond_7b
    move-object v8, p0

    .line 125
    :goto_7c
    monitor-exit v1

    .line 126
    return-void

    .line 127
    :goto_7e
    monitor-exit v1
    :try_end_7f
    .catchall {:try_start_61 .. :try_end_7f} :catchall_68

    .line 128
    throw v0
.end method

.method public static synthetic b(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/util/List;)V
    .registers 6

    .line 1
    invoke-direct/range {p0 .. p5}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->lambda$aggregateThingsGetSuccessTimeCost$5(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/util/List;)V

    .line 2
    .line 3
    .line 4
    return-void
.end method

.method public static synthetic c(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;Ljava/lang/Boolean;)V
    .registers 2

    .line 1
    invoke-direct {p0, p1}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->lambda$thingsGetErrorIncrement$2(Ljava/lang/Boolean;)V

    .line 2
    .line 3
    .line 4
    return-void
.end method

.method public static synthetic d(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/util/ArrayList;Ljava/util/List;)V
    .registers 7

    .line 1
    invoke-direct/range {p0 .. p6}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->lambda$aggregateDevServicesSynSuccessTimeCost$6(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/util/ArrayList;Ljava/util/List;)V

    .line 2
    .line 3
    .line 4
    return-void
.end method

.method public static synthetic e(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;Ljava/lang/Boolean;)V
    .registers 2

    .line 1
    invoke-direct {p0, p1}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->lambda$devServicesSynErrorIncrement$3(Ljava/lang/Boolean;)V

    .line 2
    .line 3
    .line 4
    return-void
.end method

.method public static synthetic f(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;Ljava/lang/Boolean;)V
    .registers 2

    .line 1
    invoke-direct {p0, p1}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->lambda$aggregateRequestTrackData$4(Ljava/lang/Boolean;)V

    .line 2
    .line 3
    .line 4
    return-void
.end method

.method public static synthetic g(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;JLjava/lang/Boolean;)V
    .registers 8

    .line 1
    invoke-direct/range {p0 .. p7}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->lambda$addThingsGetSuccessTimeCost$0(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;JLjava/lang/Boolean;)V

    .line 2
    .line 3
    .line 4
    return-void
.end method

.method private generateCloudRequestKey(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;
    .registers 8

    .line 1
    invoke-static {p1}, Landroid/text/TextUtils;->isEmpty(Ljava/lang/CharSequence;)Z

    .line 2
    .line 3
    .line 4
    move-result v0

    .line 5
    const-string v1, "#"

    .line 6
    .line 7
    if-nez v0, :cond_18

    .line 8
    .line 9
    new-instance v0, Ljava/lang/StringBuilder;

    .line 10
    .line 11
    invoke-direct {v0}, Ljava/lang/StringBuilder;-><init>()V

    .line 12
    .line 13
    .line 14
    invoke-virtual {v0, p1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 15
    .line 16
    .line 17
    invoke-virtual {v0, v1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 18
    .line 19
    .line 20
    invoke-virtual {v0}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    .line 21
    .line 22
    .line 23
    move-result-object p1

    .line 24
    goto :goto_1a

    .line 25
    :cond_18
    const-string p1, "nullOrEmpty#"

    .line 26
    .line 27
    :goto_1a
    invoke-static {p2}, Landroid/text/TextUtils;->isEmpty(Ljava/lang/CharSequence;)Z

    .line 28
    .line 29
    .line 30
    move-result v0

    .line 31
    const-string v2, "nullOrEmpty"

    .line 32
    .line 33
    if-nez v0, :cond_35

    .line 34
    .line 35
    new-instance v0, Ljava/lang/StringBuilder;

    .line 36
    .line 37
    invoke-direct {v0}, Ljava/lang/StringBuilder;-><init>()V

    .line 38
    .line 39
    .line 40
    invoke-virtual {v0, p1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 41
    .line 42
    .line 43
    invoke-virtual {v0, p2}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 44
    .line 45
    .line 46
    invoke-virtual {v0, v1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 47
    .line 48
    .line 49
    invoke-virtual {v0}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    .line 50
    .line 51
    .line 52
    move-result-object p1

    .line 53
    goto :goto_47

    .line 54
    :cond_35
    new-instance p2, Ljava/lang/StringBuilder;

    .line 55
    .line 56
    invoke-direct {p2}, Ljava/lang/StringBuilder;-><init>()V

    .line 57
    .line 58
    .line 59
    invoke-virtual {p2, p1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 60
    .line 61
    .line 62
    invoke-virtual {p2, v2}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 63
    .line 64
    .line 65
    invoke-virtual {p2, v1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 66
    .line 67
    .line 68
    invoke-virtual {p2}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    .line 69
    .line 70
    .line 71
    move-result-object p1

    .line 72
    :goto_47
    invoke-static {p3}, Landroid/text/TextUtils;->isEmpty(Ljava/lang/CharSequence;)Z

    .line 73
    .line 74
    .line 75
    move-result p2

    .line 76
    if-nez p2, :cond_60

    .line 77
    .line 78
    new-instance p2, Ljava/lang/StringBuilder;

    .line 79
    .line 80
    invoke-direct {p2}, Ljava/lang/StringBuilder;-><init>()V

    .line 81
    .line 82
    .line 83
    invoke-virtual {p2, p1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 84
    .line 85
    .line 86
    invoke-virtual {p2, p3}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 87
    .line 88
    .line 89
    invoke-virtual {p2, v1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 90
    .line 91
    .line 92
    invoke-virtual {p2}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    .line 93
    .line 94
    .line 95
    move-result-object p1

    .line 96
    goto :goto_72

    .line 97
    :cond_60
    new-instance p2, Ljava/lang/StringBuilder;

    .line 98
    .line 99
    invoke-direct {p2}, Ljava/lang/StringBuilder;-><init>()V

    .line 100
    .line 101
    .line 102
    invoke-virtual {p2, p1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 103
    .line 104
    .line 105
    invoke-virtual {p2, v2}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 106
    .line 107
    .line 108
    invoke-virtual {p2, v1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 109
    .line 110
    .line 111
    invoke-virtual {p2}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    .line 112
    .line 113
    .line 114
    move-result-object p1

    .line 115
    :goto_72
    invoke-static {p4}, Landroid/text/TextUtils;->isEmpty(Ljava/lang/CharSequence;)Z

    .line 116
    .line 117
    .line 118
    move-result p2

    .line 119
    if-nez p2, :cond_88

    .line 120
    .line 121
    new-instance p2, Ljava/lang/StringBuilder;

    .line 122
    .line 123
    invoke-direct {p2}, Ljava/lang/StringBuilder;-><init>()V

    .line 124
    .line 125
    .line 126
    invoke-virtual {p2, p1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 127
    .line 128
    .line 129
    invoke-virtual {p2, p4}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 130
    .line 131
    .line 132
    invoke-virtual {p2}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    .line 133
    .line 134
    .line 135
    move-result-object p1

    .line 136
    return-object p1

    .line 137
    :cond_88
    new-instance p2, Ljava/lang/StringBuilder;

    .line 138
    .line 139
    invoke-direct {p2}, Ljava/lang/StringBuilder;-><init>()V

    .line 140
    .line 141
    .line 142
    invoke-virtual {p2, p1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 143
    .line 144
    .line 145
    invoke-virtual {p2, v2}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    .line 146
    .line 147
    .line 148
    invoke-virtual {p2}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;

    .line 149
    .line 150
    .line 151
    move-result-object p1

    .line 152
    return-object p1
.end method

.method public static getInstance()Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;
    .registers 1

    .line 1
    sget-object v0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->INSTANCE:Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;

    .line 2
    .line 3
    return-object v0
.end method

.method private synthetic lambda$addDevServicesSynSuccessTimeCost$1(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;JLjava/lang/Boolean;)V
    .registers 8
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 1
    iget-object p7, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynSuccessTimeCost:Ljava/util/Map;

    .line 2
    .line 3
    monitor-enter p7

    .line 4
    :try_start_3
    invoke-direct {p0, p1, p2, p3, p4}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->generateCloudRequestKey(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;

    .line 5
    .line 6
    .line 7
    move-result-object p1

    .line 8
    iget-object p2, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynSuccessTimeCost:Ljava/util/Map;

    .line 9
    .line 10
    if-eqz p2, :cond_31

    .line 11
    .line 12
    const-string p2, "nullOrEmpty#nullOrEmpty#nullOrEmpty#nullOrEmpty"

    .line 13
    .line 14
    invoke-virtual {p2, p1}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z

    .line 15
    .line 16
    .line 17
    move-result p2

    .line 18
    if-nez p2, :cond_31

    .line 19
    .line 20
    iget-object p2, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynSuccessTimeCost:Ljava/util/Map;

    .line 21
    .line 22
    invoke-interface {p2, p1}, Ljava/util/Map;->get(Ljava/lang/Object;)Ljava/lang/Object;

    .line 23
    .line 24
    .line 25
    move-result-object p2

    .line 26
    check-cast p2, Ljava/util/ArrayList;

    .line 27
    .line 28
    if-nez p2, :cond_2a

    .line 29
    .line 30
    new-instance p2, Ljava/util/ArrayList;

    .line 31
    .line 32
    invoke-direct {p2}, Ljava/util/ArrayList;-><init>()V

    .line 33
    .line 34
    .line 35
    iget-object p3, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynSuccessTimeCost:Ljava/util/Map;

    .line 36
    .line 37
    invoke-interface {p3, p1, p2}, Ljava/util/Map;->put(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;

    .line 38
    .line 39
    .line 40
    goto :goto_2a

    .line 41
    :catchall_28
    move-exception p1

    .line 42
    goto :goto_33

    .line 43
    :cond_2a
    :goto_2a
    invoke-static {p5, p6}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    .line 44
    .line 45
    .line 46
    move-result-object p1

    .line 47
    invoke-virtual {p2, p1}, Ljava/util/ArrayList;->add(Ljava/lang/Object;)Z

    .line 48
    .line 49
    .line 50
    :cond_31
    monitor-exit p7

    .line 51
    return-void

    .line 52
    :goto_33
    monitor-exit p7
    :try_end_34
    .catchall {:try_start_3 .. :try_end_34} :catchall_28

    .line 53
    throw p1
.end method

.method private synthetic lambda$addThingsGetSuccessTimeCost$0(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;JLjava/lang/Boolean;)V
    .registers 8
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 1
    iget-object p7, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetSuccessTimeCost:Ljava/util/Map;

    .line 2
    .line 3
    monitor-enter p7

    .line 4
    :try_start_3
    invoke-direct {p0, p1, p2, p3, p4}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->generateCloudRequestKey(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;

    .line 5
    .line 6
    .line 7
    move-result-object p1

    .line 8
    iget-object p2, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetSuccessTimeCost:Ljava/util/Map;

    .line 9
    .line 10
    if-eqz p2, :cond_31

    .line 11
    .line 12
    const-string p2, "nullOrEmpty#nullOrEmpty#nullOrEmpty#nullOrEmpty"

    .line 13
    .line 14
    invoke-virtual {p2, p1}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z

    .line 15
    .line 16
    .line 17
    move-result p2

    .line 18
    if-nez p2, :cond_31

    .line 19
    .line 20
    iget-object p2, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetSuccessTimeCost:Ljava/util/Map;

    .line 21
    .line 22
    invoke-interface {p2, p1}, Ljava/util/Map;->get(Ljava/lang/Object;)Ljava/lang/Object;

    .line 23
    .line 24
    .line 25
    move-result-object p2

    .line 26
    check-cast p2, Ljava/util/ArrayList;

    .line 27
    .line 28
    if-nez p2, :cond_2a

    .line 29
    .line 30
    new-instance p2, Ljava/util/ArrayList;

    .line 31
    .line 32
    invoke-direct {p2}, Ljava/util/ArrayList;-><init>()V

    .line 33
    .line 34
    .line 35
    iget-object p3, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetSuccessTimeCost:Ljava/util/Map;

    .line 36
    .line 37
    invoke-interface {p3, p1, p2}, Ljava/util/Map;->put(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;

    .line 38
    .line 39
    .line 40
    goto :goto_2a

    .line 41
    :catchall_28
    move-exception p1

    .line 42
    goto :goto_33

    .line 43
    :cond_2a
    :goto_2a
    invoke-static {p5, p6}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    .line 44
    .line 45
    .line 46
    move-result-object p1

    .line 47
    invoke-virtual {p2, p1}, Ljava/util/ArrayList;->add(Ljava/lang/Object;)Z

    .line 48
    .line 49
    .line 50
    :cond_31
    monitor-exit p7

    .line 51
    return-void

    .line 52
    :goto_33
    monitor-exit p7
    :try_end_34
    .catchall {:try_start_3 .. :try_end_34} :catchall_28

    .line 53
    throw p1
.end method

.method private synthetic lambda$aggregateDevServicesSynSuccessTimeCost$6(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/util/ArrayList;Ljava/util/List;)V
    .registers 16
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 1
    sget-object v0, Lue1/d;->c:Lcom/tplink/libutility/provider/ICloudInteractionTrackingProvider;

    .line 2
    .line 3
    iget-object p6, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynErrorCnt:Ljava/util/concurrent/atomic/AtomicInteger;

    .line 4
    .line 5
    invoke-virtual {p6}, Ljava/util/concurrent/atomic/AtomicInteger;->get()I

    .line 6
    .line 7
    .line 8
    move-result v7

    .line 9
    const-string v1, "cloudInteractionTracking"

    .line 10
    .line 11
    const-string v2, "dev_services_syn"

    .line 12
    .line 13
    move-object v3, p1

    .line 14
    move-object v4, p2

    .line 15
    move-object v5, p3

    .line 16
    move-object v6, p4

    .line 17
    move-object v8, p5

    .line 18
    invoke-interface/range {v0 .. v8}, Lcom/tplink/libutility/provider/ICloudInteractionTrackingProvider;->httpRequestAggregate(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;ILjava/util/ArrayList;)V

    .line 19
    .line 20
    .line 21
    return-void
.end method

.method private synthetic lambda$aggregateRequestTrackData$4(Ljava/lang/Boolean;)V
    .registers 2
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 1
    invoke-direct {p0}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->aggregateThingsGetSuccessTimeCost()V

    .line 2
    .line 3
    .line 4
    invoke-direct {p0}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->aggregateDevServicesSynSuccessTimeCost()V

    .line 5
    .line 6
    .line 7
    return-void
.end method

.method private synthetic lambda$aggregateThingsGetSuccessTimeCost$5(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/util/List;)V
    .registers 15
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 1
    sget-object v0, Lue1/d;->c:Lcom/tplink/libutility/provider/ICloudInteractionTrackingProvider;

    .line 2
    .line 3
    iget-object v1, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetErrorCnt:Ljava/util/concurrent/atomic/AtomicInteger;

    .line 4
    .line 5
    invoke-virtual {v1}, Ljava/util/concurrent/atomic/AtomicInteger;->get()I

    .line 6
    .line 7
    .line 8
    move-result v7

    .line 9
    move-object v8, p5

    .line 10
    check-cast v8, Ljava/util/ArrayList;

    .line 11
    .line 12
    const-string v1, "cloudInteractionTracking"

    .line 13
    .line 14
    const-string/jumbo v2, "things_get"

    .line 15
    .line 16
    .line 17
    move-object v3, p1

    .line 18
    move-object v4, p2

    .line 19
    move-object v5, p3

    .line 20
    move-object v6, p4

    .line 21
    invoke-interface/range {v0 .. v8}, Lcom/tplink/libutility/provider/ICloudInteractionTrackingProvider;->httpRequestAggregate(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;ILjava/util/ArrayList;)V

    .line 22
    .line 23
    .line 24
    return-void
.end method

.method private synthetic lambda$devServicesSynErrorIncrement$3(Ljava/lang/Boolean;)V
    .registers 2
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 1
    iget-object p1, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mDevServicesSynErrorCnt:Ljava/util/concurrent/atomic/AtomicInteger;

    .line 2
    .line 3
    invoke-virtual {p1}, Ljava/util/concurrent/atomic/AtomicInteger;->incrementAndGet()I

    .line 4
    .line 5
    .line 6
    return-void
.end method

.method private synthetic lambda$thingsGetErrorIncrement$2(Ljava/lang/Boolean;)V
    .registers 3
    .annotation system Ldalvik/annotation/Throws;
        value = {
            Ljava/lang/Exception;
        }
    .end annotation

    .line 1
    iget-object p1, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetSuccessTimeCost:Ljava/util/Map;

    .line 2
    .line 3
    monitor-enter p1

    .line 4
    :try_start_3
    iget-object v0, p0, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->mThingsGetErrorCnt:Ljava/util/concurrent/atomic/AtomicInteger;

    .line 5
    .line 6
    invoke-virtual {v0}, Ljava/util/concurrent/atomic/AtomicInteger;->incrementAndGet()I

    .line 7
    .line 8
    .line 9
    monitor-exit p1

    .line 10
    return-void

    .line 11
    :catchall_a
    move-exception v0

    .line 12
    monitor-exit p1
    :try_end_c
    .catchall {:try_start_3 .. :try_end_c} :catchall_a

    .line 13
    throw v0
.end method

.method private parseRequestKey(Ljava/lang/String;)[Ljava/lang/String;
    .registers 5

    .line 1
    invoke-static {p1}, Landroid/text/TextUtils;->isEmpty(Ljava/lang/CharSequence;)Z

    .line 2
    .line 3
    .line 4
    move-result v0

    .line 5
    if-nez v0, :cond_26

    .line 6
    .line 7
    const-string v0, "#"

    .line 8
    .line 9
    invoke-virtual {p1, v0}, Ljava/lang/String;->split(Ljava/lang/String;)[Ljava/lang/String;

    .line 10
    .line 11
    .line 12
    move-result-object p1

    .line 13
    array-length v0, p1

    .line 14
    const/4 v1, 0x4

    .line 15
    if-ne v0, v1, :cond_26

    .line 16
    .line 17
    const/4 v0, 0x0

    .line 18
    :goto_11
    array-length v1, p1

    .line 19
    if-ge v0, v1, :cond_25

    .line 20
    .line 21
    const-string v1, "nullOrEmpty"

    .line 22
    .line 23
    aget-object v2, p1, v0

    .line 24
    .line 25
    invoke-virtual {v1, v2}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z

    .line 26
    .line 27
    .line 28
    move-result v1

    .line 29
    if-eqz v1, :cond_22

    .line 30
    .line 31
    const-string v1, ""

    .line 32
    .line 33
    aput-object v1, p1, v0

    .line 34
    .line 35
    :cond_22
    add-int/lit8 v0, v0, 0x1

    .line 36
    .line 37
    goto :goto_11

    .line 38
    :cond_25
    return-object p1

    .line 39
    :cond_26
    const/4 p1, 0x0

    .line 40
    return-object p1
.end method


# virtual methods
.method public addDevServicesSynSuccessTimeCost(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;J)V
    .registers 16

    .line 1
    sget-object v0, Ljava/lang/Boolean;->TRUE:Ljava/lang/Boolean;

    .line 2
    .line 3
    invoke-static {v0}, Lps1/r;->F0(Ljava/lang/Object;)Lps1/r;

    .line 4
    .line 5
    .line 6
    move-result-object v0

    .line 7
    invoke-static {}, Lgt1/a;->c()Lps1/x;

    .line 8
    .line 9
    .line 10
    move-result-object v1

    .line 11
    invoke-virtual {v0, v1}, Lps1/r;->u1(Lps1/x;)Lps1/r;

    .line 12
    .line 13
    .line 14
    move-result-object v0

    .line 15
    new-instance v1, Lse1/c;

    .line 16
    .line 17
    move-object v2, p0

    .line 18
    move-object v3, p1

    .line 19
    move-object v4, p2

    .line 20
    move-object v5, p3

    .line 21
    move-object v6, p4

    .line 22
    move-wide v7, p5

    .line 23
    invoke-direct/range {v1 .. v8}, Lse1/c;-><init>(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;J)V

    .line 24
    .line 25
    .line 26
    invoke-virtual {v0, v1}, Lps1/r;->Y(Lts1/g;)Lps1/r;

    .line 27
    .line 28
    .line 29
    move-result-object p1

    .line 30
    invoke-virtual {p1}, Lps1/r;->o1()Lio/reactivex/disposables/b;

    .line 31
    .line 32
    .line 33
    return-void
.end method

.method public addThingsGetSuccessTimeCost(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;J)V
    .registers 16

    .line 1
    sget-object v0, Ljava/lang/Boolean;->TRUE:Ljava/lang/Boolean;

    .line 2
    .line 3
    invoke-static {v0}, Lps1/r;->F0(Ljava/lang/Object;)Lps1/r;

    .line 4
    .line 5
    .line 6
    move-result-object v0

    .line 7
    invoke-static {}, Lgt1/a;->c()Lps1/x;

    .line 8
    .line 9
    .line 10
    move-result-object v1

    .line 11
    invoke-virtual {v0, v1}, Lps1/r;->u1(Lps1/x;)Lps1/r;

    .line 12
    .line 13
    .line 14
    move-result-object v0

    .line 15
    new-instance v1, Lse1/e;

    .line 16
    .line 17
    move-object v2, p0

    .line 18
    move-object v3, p1

    .line 19
    move-object v4, p2

    .line 20
    move-object v5, p3

    .line 21
    move-object v6, p4

    .line 22
    move-wide v7, p5

    .line 23
    invoke-direct/range {v1 .. v8}, Lse1/e;-><init>(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;J)V

    .line 24
    .line 25
    .line 26
    invoke-virtual {v0, v1}, Lps1/r;->Y(Lts1/g;)Lps1/r;

    .line 27
    .line 28
    .line 29
    move-result-object p1

    .line 30
    invoke-virtual {p1}, Lps1/r;->o1()Lio/reactivex/disposables/b;

    .line 31
    .line 32
    .line 33
    return-void
.end method

.method public aggregateRequestTrackData()V
    .registers 3

    .line 1
    sget-object v0, Ljava/lang/Boolean;->TRUE:Ljava/lang/Boolean;

    .line 2
    .line 3
    invoke-static {v0}, Lps1/r;->F0(Ljava/lang/Object;)Lps1/r;

    .line 4
    .line 5
    .line 6
    move-result-object v0

    .line 7
    invoke-static {}, Lgt1/a;->c()Lps1/x;

    .line 8
    .line 9
    .line 10
    move-result-object v1

    .line 11
    invoke-virtual {v0, v1}, Lps1/r;->u1(Lps1/x;)Lps1/r;

    .line 12
    .line 13
    .line 14
    move-result-object v0

    .line 15
    new-instance v1, Lse1/d;

    .line 16
    .line 17
    invoke-direct {v1, p0}, Lse1/d;-><init>(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;)V

    .line 18
    .line 19
    .line 20
    invoke-virtual {v0, v1}, Lps1/r;->Y(Lts1/g;)Lps1/r;

    .line 21
    .line 22
    .line 23
    move-result-object v0

    .line 24
    invoke-virtual {v0}, Lps1/r;->o1()Lio/reactivex/disposables/b;

    .line 25
    .line 26
    .line 27
    return-void
.end method

.method public devServicesSynErrorIncrement()V
    .registers 3

    .line 1
    sget-object v0, Ljava/lang/Boolean;->TRUE:Ljava/lang/Boolean;

    .line 2
    .line 3
    invoke-static {v0}, Lps1/r;->F0(Ljava/lang/Object;)Lps1/r;

    .line 4
    .line 5
    .line 6
    move-result-object v0

    .line 7
    invoke-static {}, Lgt1/a;->c()Lps1/x;

    .line 8
    .line 9
    .line 10
    move-result-object v1

    .line 11
    invoke-virtual {v0, v1}, Lps1/r;->u1(Lps1/x;)Lps1/r;

    .line 12
    .line 13
    .line 14
    move-result-object v0

    .line 15
    new-instance v1, Lse1/a;

    .line 16
    .line 17
    invoke-direct {v1, p0}, Lse1/a;-><init>(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;)V

    .line 18
    .line 19
    .line 20
    invoke-virtual {v0, v1}, Lps1/r;->Y(Lts1/g;)Lps1/r;

    .line 21
    .line 22
    .line 23
    move-result-object v0

    .line 24
    invoke-virtual {v0}, Lps1/r;->o1()Lio/reactivex/disposables/b;

    .line 25
    .line 26
    .line 27
    return-void
.end method

.method public httpTracking(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Throwable;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Long;Ljava/lang/Long;Ljava/lang/String;Ljava/lang/String;)V
    .registers 22

    .line 1
    sget-object v0, Lue1/d;->c:Lcom/tplink/libutility/provider/ICloudInteractionTrackingProvider;

    .line 2
    .line 3
    invoke-virtual/range {p6 .. p6}, Ljava/lang/Long;->longValue()J

    .line 4
    .line 5
    .line 6
    move-result-wide v6

    .line 7
    invoke-virtual/range {p7 .. p7}, Ljava/lang/Long;->longValue()J

    .line 8
    .line 9
    .line 10
    move-result-wide v8

    .line 11
    move-object v1, p1

    .line 12
    move-object v2, p2

    .line 13
    move-object v3, p3

    .line 14
    move-object/from16 v4, p4

    .line 15
    .line 16
    move-object/from16 v5, p5

    .line 17
    .line 18
    move-object/from16 v10, p8

    .line 19
    .line 20
    move-object/from16 v11, p9

    .line 21
    .line 22
    invoke-interface/range {v0 .. v11}, Lcom/tplink/libutility/provider/ICloudInteractionTrackingProvider;->httpTracking(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Throwable;Ljava/lang/String;Ljava/lang/String;JJLjava/lang/String;Ljava/lang/String;)V

    .line 23
    .line 24
    .line 25
    return-void
.end method

.method public httpTrackingWithTransaction(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Throwable;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Long;Ljava/lang/Long;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Boolean;Ljava/lang/Boolean;)V
    .registers 28

    .line 1
    sget-object v0, Lue1/d;->c:Lcom/tplink/libutility/provider/ICloudInteractionTrackingProvider;

    .line 2
    .line 3
    invoke-virtual/range {p6 .. p6}, Ljava/lang/Long;->longValue()J

    .line 4
    .line 5
    .line 6
    move-result-wide v6

    .line 7
    invoke-virtual/range {p7 .. p7}, Ljava/lang/Long;->longValue()J

    .line 8
    .line 9
    .line 10
    move-result-wide v8

    .line 11
    move-object/from16 v1, p1

    .line 12
    .line 13
    move-object/from16 v2, p2

    .line 14
    .line 15
    move-object/from16 v3, p3

    .line 16
    .line 17
    move-object/from16 v4, p4

    .line 18
    .line 19
    move-object/from16 v5, p5

    .line 20
    .line 21
    move-object/from16 v10, p8

    .line 22
    .line 23
    move-object/from16 v11, p9

    .line 24
    .line 25
    move-object/from16 v12, p10

    .line 26
    .line 27
    move-object/from16 v13, p11

    .line 28
    .line 29
    move-object/from16 v14, p12

    .line 30
    .line 31
    invoke-interface/range {v0 .. v14}, Lcom/tplink/libutility/provider/ICloudInteractionTrackingProvider;->httpTrackingWithTransaction(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Throwable;Ljava/lang/String;Ljava/lang/String;JJLjava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Boolean;Ljava/lang/Boolean;)V

    .line 32
    .line 33
    .line 34
    return-void
.end method

.method public mqttTracking(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Throwable;Ljava/lang/Long;Ljava/lang/Long;Ljava/lang/String;Ljava/lang/Boolean;Ljava/lang/Boolean;)V
    .registers 20

    .line 1
    sget-object v0, Lue1/d;->c:Lcom/tplink/libutility/provider/ICloudInteractionTrackingProvider;

    .line 2
    .line 3
    invoke-virtual {p4}, Ljava/lang/Long;->longValue()J

    .line 4
    .line 5
    .line 6
    move-result-wide v4

    .line 7
    invoke-virtual/range {p5 .. p5}, Ljava/lang/Long;->longValue()J

    .line 8
    .line 9
    .line 10
    move-result-wide v6

    .line 11
    move-object v1, p1

    .line 12
    move-object v2, p2

    .line 13
    move-object v3, p3

    .line 14
    move-object/from16 v8, p6

    .line 15
    .line 16
    move-object/from16 v9, p7

    .line 17
    .line 18
    move-object/from16 v10, p8

    .line 19
    .line 20
    invoke-interface/range {v0 .. v10}, Lcom/tplink/libutility/provider/ICloudInteractionTrackingProvider;->mqttTracking(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Throwable;JJLjava/lang/String;Ljava/lang/Boolean;Ljava/lang/Boolean;)V

    .line 21
    .line 22
    .line 23
    return-void
.end method

.method public thingsGetErrorIncrement()V
    .registers 3

    .line 1
    sget-object v0, Ljava/lang/Boolean;->TRUE:Ljava/lang/Boolean;

    .line 2
    .line 3
    invoke-static {v0}, Lps1/r;->F0(Ljava/lang/Object;)Lps1/r;

    .line 4
    .line 5
    .line 6
    move-result-object v0

    .line 7
    invoke-static {}, Lgt1/a;->c()Lps1/x;

    .line 8
    .line 9
    .line 10
    move-result-object v1

    .line 11
    invoke-virtual {v0, v1}, Lps1/r;->u1(Lps1/x;)Lps1/r;

    .line 12
    .line 13
    .line 14
    move-result-object v0

    .line 15
    new-instance v1, Lse1/f;

    .line 16
    .line 17
    invoke-direct {v1, p0}, Lse1/f;-><init>(Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;)V

    .line 18
    .line 19
    .line 20
    invoke-virtual {v0, v1}, Lps1/r;->Y(Lts1/g;)Lps1/r;

    .line 21
    .line 22
    .line 23
    move-result-object v0

    .line 24
    invoke-virtual {v0}, Lps1/r;->o1()Lio/reactivex/disposables/b;

    .line 25
    .line 26
    .line 27
    return-void
.end method
